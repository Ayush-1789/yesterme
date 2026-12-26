import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { Rooms, type Connection } from '../server/rooms';
import { createGameServer } from '../server/server';
import { ARENA, BULLET } from '../src/config/balance';
import { DUEL, ONLINE } from '../src/config/duel';
import { Match } from '../src/net/match';
import { decode, encode } from '../src/net/packet';
import type { ServerMessage } from '../src/net/messages';
import { BTN, packCommand } from '../src/sim/command';
import { Duel } from '../src/sim/duel';
import { Rng, aimAlong } from '../src/sim/math';

const RIGHT = 0;

describe('duel', () => {
  const close = () => {
    const duel = new Duel();
    duel.fighters[0]!.x = 500;
    duel.fighters[1]!.x = 600;
    for (const f of duel.fighters) f.safe = 0;
    return duel;
  };
  const shoot = packCommand(BTN.fire, RIGHT);

  it('takes seven hits to bring a ship down', () => {
    const duel = close();
    let hits = 0;
    for (let i = 0; i < 300 && duel.fighters[1]!.down === 0; i++) {
      duel.step([shoot, 0]);
      hits += duel.events.filter((e) => e.type === 'hit').length;
    }
    expect(hits).toBe(7);
    expect(duel.fighters.map((f) => f.wins)).toEqual([1, 0]);
    for (let i = 0; i < DUEL.downTicks; i++) duel.step([0, 0]);
    expect(duel.fighters[1]).toMatchObject({ health: DUEL.health, down: 0 });
  });

  it('heals only after five seconds without a hit', () => {
    const duel = close();
    duel.step([shoot, 0]);
    while (duel.fighters[1]!.health === DUEL.health) duel.step([0, 0]);
    const hurt = DUEL.health - DUEL.bulletDamage;
    for (let i = 0; i < DUEL.healAfter; i++) duel.step([0, 0]);
    expect(duel.fighters[1]!.health).toBe(hurt);
    for (let i = 0; i < 60; i++) duel.step([0, 0]);
    expect(duel.fighters[1]!.health).toBeCloseTo(hurt + 10);
  });

  it('lets you dash through bullets', () => {
    const duel = close();
    duel.step([shoot, 0]);
    const reach = Math.floor((100 - BULLET.muzzle - 40) / BULLET.speed);
    for (let i = 0; i < reach; i++) duel.step([0, 0]);
    for (let i = 0; i < 20; i++) duel.step([0, packCommand(BTN.left | BTN.dash, 0)]);
    expect(duel.fighters[1]!.health).toBe(DUEL.health);
  });
});

describe('packets', () => {
  const packet = {
    match: 0xfffffffe, tick: 90, got: 80, sentAt: 123456, echo: 123400, held: 12, checkTick: 60, checkHash: 0xdeadbeef,
    first: 85, inputs: [0, 65535, 1234],
  };

  it('arrive as they were sent', () => {
    expect(decode(encode(packet).buffer)).toEqual(packet);
  });

  it('are refused when they are broken', () => {
    const bytes = encode(packet);
    expect(decode(bytes.slice(0, -1).buffer)).toBeNull();
    expect(decode(new ArrayBuffer(3))).toBeNull();
  });
});

/** Plays two phones against each other over a made-up network. */
function playOver(net: { delay: number; jitter: number; loss: number }, seconds: number, lateStart = 0) {
  const rng = new Rng(7);
  // Their clocks have nothing to do with each other.
  const phones = [0, 1].map((seat) => ({
    match: new Match(42, seat), clock: seat * 50_000 + 1000, owed: 0, input: 0, sent: 0, stalled: 0, hits: 0, jumps: [] as number[],
  }));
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
      if (seat === 1 && time < lateStart) return;
      const { match } = p;
      const { events, jumpX, jumpY } = match.settle();
      p.hits += events.filter((e) => e.type === 'hit').length;
      if (frame > frames / 2) p.jumps.push(Math.hypot(jumpX, jumpY));
      p.owed = Math.min(p.owed + match.pace, 6);
      while (p.owed >= 1 && !match.waiting) {
        p.owed--;
        if (rng.next() < 0.06) p.input = Math.floor(rng.next() * 64);
        const [you, them] = [match.now.fighters[seat]!, match.now.fighters[1 - seat]!];
        match.advance(packCommand(p.input, aimAlong(them.x - you.x, them.y - you.y)));
      }
      if (match.waiting) {
        p.owed = Math.min(p.owed, 1);
        if (frame > frames / 2) p.stalled++;
      }
      const bytes = encode(match.packet(p.clock + time));
      p.sent += bytes.length;
      if (rng.next() >= net.loss) wire.push({ at: time + net.delay + rng.next() * net.jitter, to: 1 - seat, bytes: bytes.buffer });
    });
  }
  return phones;
}

describe('a match over the internet', () => {
  for (const [name, net] of Object.entries({
    'same Wi-Fi': { delay: 4, jitter: 4, loss: 0, ticks: 2, jumps: 0.1 },
    'two networks': { delay: 50, jitter: 10, loss: 0.01, ticks: 4, jumps: 0.3 },
    'through the server': { delay: 70, jitter: 30, loss: 0, ticks: 4, jumps: 2 },
    'a bad mobile network': { delay: 90, jitter: 80, loss: 0.1, ticks: 4, jumps: 3 },
  })) {
    it(`stays the same fight on both phones: ${name}`, () => {
      const phones = playOver(net, 60);
      for (const { match, stalled, jumps } of phones) {
        expect(match.delay).toBe(net.ticks);
        // How often a second your friend's ship visibly slides.
        expect(jumps.filter((j) => j > 10).length / 30).toBeLessThan(net.jumps);
        expect(match.differs).toBe(false);
        expect(stalled).toBe(0);
        expect(match.now.tick).toBeGreaterThan(3400);
        // There and back, plus up to a frame at each end.
        expect(match.ping).toBeGreaterThanOrEqual(net.delay * 2);
        expect(match.ping).toBeLessThan((net.delay + net.jitter) * 2 + 40);
      }
      expect(Math.abs(phones[0]!.match.now.tick - phones[1]!.match.now.tick)).toBeLessThanOrEqual(3);
      // It was a real fight, and both saw it.
      expect(phones[0]!.hits).toBeGreaterThan(20);
      expect(Math.abs(phones[0]!.hits - phones[1]!.hits)).toBeLessThanOrEqual(3);
    });
  }

  it('waits for a friend who comes later, and catches up', () => {
    const phones = playOver({ delay: 70, jitter: 20, loss: 0.02 }, 40, 8000);
    expect(phones.map((p) => p.match.differs)).toEqual([false, false]);
    expect(phones.map((p) => p.stalled)).toEqual([0, 0]);
    expect(Math.abs(phones[0]!.match.now.tick - phones[1]!.match.now.tick)).toBeLessThanOrEqual(3);
  });

  it('shortens the delay again when the ping falls, without losing a press', () => {
    const [a, b] = [new Match(1, 0), new Match(1, 1)];
    let dashes = 0;
    const seen: number[] = [];
    for (let i = 1; i <= 1200; i++) {
      const time = i * 16;
      // The answer pretends to have been on its way for this long.
      const ping = i < 400 ? 120 : 20;
      b.receive(a.packet(time), time);
      a.receive({ ...b.packet(time), echo: time - ping, held: 0 }, time);
      dashes += a.settle().events.filter((e) => e.type === 'dash').length;
      b.settle();
      a.advance(i % 60 === 0 ? BTN.dash : 0);
      b.advance(0);
      seen.push(a.delay);
    }
    expect(seen[390]).toBe(4);
    expect(seen.at(-1)).toBe(2);
    expect(dashes).toBe(19);
  });

  it('never runs further ahead than allowed', () => {
    const match = new Match(1, 0);
    while (!match.waiting) match.advance(0);
    expect(match.now.tick).toBe(ONLINE.delays[0].ticks + ONLINE.mostAhead);
    expect(match.now.fighters[0]!.x).toBeLessThan(ARENA.w);
  });

  it('notices when the two phones disagree', () => {
    const [a, b] = [new Match(1, 0), new Match(1, 1)];
    for (let i = 0; i < 200; i++) {
      a.settle();
      b.settle();
      a.advance(0);
      b.advance(0);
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

  it('hold two, and turn a third away', () => {
    const rooms = new Rooms();
    expect(seatOf(rooms, 'one').member?.seat).toBe(0);
    expect(seatOf(rooms, 'two').member?.seat).toBe(1);
    expect(seatOf(rooms, 'three').member).toBeNull();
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
    const rooms = new Rooms();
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

  it('passes bytes and signals on to the friend only', async () => {
    const host = await listen();
    const a = await join(host, 'player-one');
    await a.until(2);
    const b = await join(host, 'player-two');
    const elsewhere = await join(host, 'player-six', 'GHJKLM');
    await Promise.all([a.until(3), b.until(2), elsewhere.until(2)]);
    a.ws.send(Buffer.from([1, 2, 3]));
    a.ws.send(JSON.stringify({ t: 'signal', data: { hello: 1 } }));
    // Nobody can speak in the name of the server.
    a.ws.send(JSON.stringify({ t: 'full' }));
    a.ws.send('not json');
    a.ws.send(JSON.stringify({ t: 'beat' }));
    await Promise.all([a.until(4), b.until(4)]);
    expect(b.got.slice(2)).toEqual([Buffer.from([1, 2, 3]), { t: 'signal', data: { hello: 1 } }]);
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
