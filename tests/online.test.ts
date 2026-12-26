import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { Rooms, type Connection } from '../server/rooms';
import { createGameServer } from '../server/server';
import { NET } from '../src/config/online';
import { Match } from '../src/net/match';
import { forSeats, type ServerMessage } from '../src/net/messages';
import { NEVER, decode, encode } from '../src/net/packet';
import type { Plan } from '../src/sim/online/fight';
import { Rng } from '../src/sim/math';
import { Bot, planOf } from './onlineBot';

const PLANS: Record<string, Plan> = {
  possession: planOf('possession', [0, 1, 2, 3], { seed: 5, arena: 'wormholes', ships: ['dart', 'drifter', 'longshot', 'phantom'] }),
  heist: planOf('heist', [0, 1], { seed: 5, arena: 'bumpers', ships: ['longshot', 'drifter'] }),
  boss: planOf('boss', [1, 0, 1, 1], { seed: 5, ships: ['phantom', 'dart', 'drifter', 'dart'] }),
};

describe('packets', () => {
  const packet = {
    match: 0xfffffffe, from: 1, tick: 90, sentAt: 123456, checkTick: 60, checkHash: 0xdeadbeef, lost: 4,
    peers: [{ got: 80, echo: 57000, held: 12 }, { got: 92, echo: 0, held: NEVER }, { got: 70, echo: 3, held: 900 }],
    streams: [{ seat: 1, first: 85, inputs: [0, 65535, 1 << 19] }, { seat: 2, first: 3, inputs: [] }],
  };

  it('arrive as they were sent', () => {
    expect(decode(encode(packet).buffer)).toEqual(packet);
  });

  it('are refused when they are broken', () => {
    const bytes = encode(packet);
    for (let n = 0; n < bytes.length; n++) expect(decode(bytes.slice(0, n).buffer)).toBeNull();
    expect(decode(encode({ ...packet, from: 3 }).buffer)).toBeNull();
  });
});

interface Net {
  delay: number;
  jitter: number;
  loss: number;
}

/** Plays up to four phones against each other over a made-up network. gone: a phone that switches off for good. */
function playOver(plan: Plan, net: Net, seconds: number, { late = 0, gone = -1, goneAt = Infinity } = {}) {
  const rng = new Rng(7);
  // Their clocks have nothing to do with each other.
  const phones = plan.sides.map((_, seat) => {
    const clock = seat * 50_000 + 1000;
    return { match: new Match(42, seat, plan, clock), bot: new Bot(seat, 3), clock, owed: 0, bytes: 0, stalled: 0, hits: 0, jumps: 0 };
  });
  const wire: { at: number; to: number; bytes: ArrayBuffer }[] = [];
  const frames = seconds * 60;
  for (let frame = 0; frame < frames; frame++) {
    const time = (frame * 1000) / 60;
    for (let i = wire.length - 1; i >= 0; i--) {
      if (wire[i]!.at > time) continue;
      const [{ to, bytes }] = wire.splice(i, 1) as [typeof wire[number]];
      phones[to]!.match.receive(decode(bytes)!, phones[to]!.clock + time);
    }
    phones.forEach((p, seat) => {
      if (plan.bots[seat] || (seat === 1 && time < late) || (seat === gone && time >= goneAt)) return;
      const { match, bot } = p;
      for (const o of match.others) if (match.silence(o, p.clock + time) > NET.lostMs) match.lose(o);
      const { events, jumps } = match.settle();
      p.hits += events.filter((e) => e.type === 'hit').length;
      if (frame > frames / 3) p.jumps += jumps.filter((j, i) => i !== seat && Math.hypot(j.x, j.y) > 10).length;
      p.owed = Math.min(p.owed + match.pace, 6);
      while (p.owed >= 1 && !match.waiting) {
        p.owed--;
        match.advance(bot.command(match.now));
      }
      if (match.waiting) {
        p.owed = Math.min(p.owed, 1);
        if (frame > 300) p.stalled++;
      }
      if (frame % 2) return;
      const bytes = encode(match.packet(p.clock + time));
      p.bytes += bytes.length;
      phones.forEach((_, to) => {
        if (to !== seat && rng.next() >= net.loss) wire.push({ at: time + net.delay + rng.next() * net.jitter, to, bytes: bytes.buffer });
      });
    });
  }
  return phones;
}

describe('a match over the internet', () => {
  const NETS: Record<string, Net> = {
    'same Wi-Fi': { delay: 4, jitter: 4, loss: 0 },
    'different networks, 120 ms': { delay: 55, jitter: 10, loss: 0.01 },
    'a bad mobile network': { delay: 90, jitter: 80, loss: 0.1 },
  };
  for (const [mode, plan] of Object.entries(PLANS)) {
    for (const [name, net] of Object.entries(NETS)) {
      it(`stays the same ${mode} on every phone: ${name}`, () => {
        const phones = playOver(plan, net, 60);
        const ticks = phones.map((p) => p.match.now.tick);
        for (const { match, stalled } of phones) {
          expect(match.differs).toBe(false);
          expect(stalled).toBe(0);
          expect(match.ping).toBeGreaterThanOrEqual(net.delay * 2);
          expect(match.ping).toBeLessThan((net.delay + net.jitter) * 2 + 40);
        }
        expect(Math.min(...ticks)).toBeGreaterThan(3400);
        expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThanOrEqual(4);
        // It was a real fight, and everybody saw it.
        const hits = phones.map((p) => p.hits);
        expect(Math.min(...hits)).toBeGreaterThan(5);
        expect(Math.max(...hits) - Math.min(...hits)).toBeLessThanOrEqual(4);
      });
    }
  }

  it('waits for a friend who comes later, and catches up', () => {
    const phones = playOver(PLANS.heist!, { delay: 70, jitter: 20, loss: 0.02 }, 40, { late: 8000 });
    expect(phones.map((p) => p.match.differs)).toEqual([false, false]);
    expect(Math.abs(phones[0]!.match.now.tick - phones[1]!.match.now.tick)).toBeLessThanOrEqual(3);
  });

  it('goes on without somebody who is gone, and all agree since when', () => {
    // Every phone has heard something else from the one that left.
    for (const goneAt of [15_000, 15_100, 21_050]) {
      const phones = playOver(PLANS.boss!, { delay: 40, jitter: 90, loss: 0.15 }, 60, { gone: 2, goneAt }).filter((_, i) => i !== 2);
      for (const { match } of phones) {
        expect(match.differs).toBe(false);
        expect(match.out).toBe(false);
        expect(match.waiting).toBe(false);
        expect(match.others).toHaveLength(2);
        expect(match.now.ships[2]!.gone).toBe(true);
        expect(match.now.phase === 'over' || match.now.tick > 2000).toBe(true);
      }
    }
  });

  it('stays the same with computer players, who send nothing', () => {
    const plan = planOf('heist', [0, 1, 0, 1], { seed: 8, arena: 'clockwork', ships: ['phantom', 'longshot', 'drifter', 'dart'], bots: [false, false, true, true] });
    const phones = playOver(plan, { delay: 55, jitter: 20, loss: 0.05 }, 60).slice(0, 2);
    for (const { match, stalled } of phones) {
      expect(match.differs).toBe(false);
      expect(stalled).toBe(0);
      expect(match.others).toHaveLength(1);
      expect(match.now.tick).toBeGreaterThan(3400);
    }
  });

  it('ends when the only rival is gone', () => {
    const [left] = playOver(PLANS.heist!, { delay: 40, jitter: 20, loss: 0 }, 30, { gone: 1, goneAt: 12_000 });
    expect(left!.match.over).toBe(true);
    expect(left!.match.now.winners).toEqual([0]);
  });

  it('tells somebody who was away for too long that it went on without them', () => {
    const [a, b] = [0, 1].map((seat) => new Match(1, seat, PLANS.heist!)) as [Match, Match];
    a.lose(1);
    b.receive(a.packet(5), 5);
    expect(b.out).toBe(true);
  });

  it('never runs further ahead than allowed', () => {
    const match = new Match(1, 0, PLANS.heist!);
    while (!match.waiting) match.advance(0);
    expect(match.now.tick).toBe(NET.delay + NET.mostAhead);
  });

  it('notices when two phones disagree', () => {
    const [a, b] = [0, 1].map((seat) => new Match(1, seat, PLANS.heist!)) as [Match, Match];
    for (let i = 0; i < 200; i++) {
      for (const m of [a, b]) {
        m.settle();
        m.advance(0);
      }
      const forged = { ...a.packet(i + 1), checkHash: 1 };
      a.receive(b.packet(i + 1), i + 1);
      b.receive(forged, i + 1);
    }
    expect(a.differs).toBe(false);
    expect(b.differs).toBe(true);
  });
});

describe('rooms', () => {
  const connection = () => {
    const got: ServerMessage[] = [];
    const c = { got, closed: false, send: (d: string | Uint8Array) => void got.push(JSON.parse(String(d))), close: () => void (c.closed = true) };
    return c satisfies Connection;
  };
  const seatOf = (rooms: Rooms, id: string, wanted: number | null = null) => {
    const c = connection();
    return { c, member: rooms.join('ABCDEF', id, 1, wanted, c, 0) };
  };

  it('hold four, and turn a fifth away', () => {
    const rooms = new Rooms();
    ['one', 'two', 'three', 'four'].forEach((id, i) => expect(seatOf(rooms, id).member?.seat).toBe(i));
    expect(seatOf(rooms, 'five').member).toBeNull();
  });

  it('keep your seat while you are in another app', () => {
    const rooms = new Rooms();
    const one = seatOf(rooms, 'one');
    rooms.leave(one.member!, 5);
    expect(seatOf(rooms, 'two').member?.seat).toBe(1);
    expect(seatOf(rooms, 'one').member?.seat).toBe(0);
  });

  it('replace a dead connection, whose end then changes nothing', () => {
    const rooms = new Rooms();
    const old = seatOf(rooms, 'one');
    const { c } = seatOf(rooms, 'one');
    expect(old.c.closed).toBe(true);
    rooms.leave(old.member!, 5);
    seatOf(rooms, 'two');
    expect(c.got.at(-1)).toMatchObject({ t: 'players', players: [{ seat: 0 }, { seat: 1 }] });
  });

  it('give away the seat of somebody who left', () => {
    const rooms = new Rooms({ seats: 2 });
    seatOf(rooms, 'one');
    rooms.leave(seatOf(rooms, 'chat app').member!, 5);
    expect(seatOf(rooms, 'browser').member?.seat).toBe(1);
  });

  it('give you your old seat back after a restart', () => {
    expect(seatOf(new Rooms(), 'two', 1).member?.seat).toBe(1);
  });

  it('are forgotten once they have been empty for a while', () => {
    const rooms = new Rooms();
    rooms.leave(seatOf(rooms, 'one').member!, 0);
    rooms.tidy(60_000);
    expect(rooms.size).toBe(1);
    rooms.tidy(11 * 60_000);
    expect(rooms.size).toBe(0);
  });
});

describe('the server', () => {
  let stop = () => {};
  afterEach(() => stop());
  const listen = async () => {
    const page = { body: Buffer.from('zipped'), type: 'text/html', forever: false };
    const server = createGameServer(new Map([['/', page]]));
    await once(server.listen(0), 'listening');
    stop = () => void server.close();
    return `127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const join = async (host: string, id: string, code = 'ABCDEF') => {
    const ws = new WebSocket(`ws://${host}/room?code=${code}&id=${id}&page=5`);
    const got: (ServerMessage | Buffer)[] = [];
    ws.on('message', (d, binary) => got.push(binary ? (d as Buffer) : (JSON.parse(String(d)) as ServerMessage)));
    await once(ws, 'open');
    return { ws, got, until: async (n: number) => { while (got.length < n) await once(ws, 'message'); } };
  };

  it('answers health checks and hands out only its own files', async () => {
    const host = await listen();
    expect((await fetch(`http://${host}/health`)).status).toBe(200);
    expect((await fetch(`http://${host}/../package.json`)).status).toBe(404);
    expect((await fetch(`http://${host}/%2e%2e/package.json`)).status).toBe(404);
  });

  it('passes bytes on only to those they are for', async () => {
    const host = await listen();
    const a = await join(host, 'player-one');
    await a.until(2);
    const b = await join(host, 'player-two');
    await b.until(2);
    const c = await join(host, 'player-three');
    await Promise.all([a.until(4), b.until(3), c.until(2)]);
    a.ws.send(forSeats([2], new Uint8Array([1])));
    a.ws.send(forSeats([1, 2], new Uint8Array([2])));
    await Promise.all([b.until(4), c.until(4)]);
    expect(b.got.slice(3)).toEqual([Buffer.from([2])]);
    expect(c.got.slice(2)).toEqual([Buffer.from([1]), Buffer.from([2])]);
  });

  it('passes bytes, talk and signals on to friends only', async () => {
    const host = await listen();
    const a = await join(host, 'player-one');
    await a.until(2);
    const b = await join(host, 'player-two');
    const elsewhere = await join(host, 'player-six', 'GHJKLM');
    await Promise.all([a.until(3), b.until(2), elsewhere.until(2)]);
    a.ws.send(forSeats([1], new Uint8Array([1, 2, 3])));
    a.ws.send(JSON.stringify({ t: 'signal', data: { hello: 1 } }));
    a.ws.send(JSON.stringify({ t: 'talk', data: 7 }));
    // Nobody can speak in the name of the server.
    a.ws.send(JSON.stringify({ t: 'full' }));
    a.ws.send('not json');
    a.ws.send(JSON.stringify({ t: 'beat' }));
    await Promise.all([a.until(4), b.until(5)]);
    expect(b.got.slice(2)).toEqual([Buffer.from([1, 2, 3]), { t: 'signal', data: { hello: 1 } }, { t: 'talk', data: 7 }]);
    expect(a.got.at(-1)).toEqual({ t: 'beat' });
    expect(elsewhere.got).toHaveLength(2);
  });

  it('refuses a broken room code', async () => {
    const host = await listen();
    const ws = new WebSocket(`ws://${host}/room?code=nope&id=player-one&page=5`);
    const [error] = (await once(ws, 'error')) as [Error];
    expect(error.message).toContain('400');
  });
});
