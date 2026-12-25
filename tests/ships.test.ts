import { describe, expect, it } from 'vitest';
import { BULLET, PLAYER, PRESSURE, STREAK, ULTIMATE } from '../src/config/balance';
import { WIDE_OFFERS } from '../src/config/shop';
import { SHIPS, SHIP_IDS, type ShipId } from '../src/config/ships';
import { TWISTS } from '../src/config/twists';
import { createRunLog, hashGame, recordCommand, recordExtra, recordRound, replayRun } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';
import { botCommand, playBot } from './bot';
import { bullet } from './bullet';

const idle = packCommand(0, 0);
const press = packCommand(BTN.ultimate, 0);

/** In a round with three of your ghosts, unharmed. */
function withGhosts(ship: ShipId): Game {
  const { game } = playBot(1, 3, false, 'medium', 'classic', { ship });
  const g = replayRun({ ...playBot(1, 3, false, 'medium', 'classic', { ship }).log, banked: false });
  expect(game.status).toBe('banked');
  g.nextRound(g.offers[0] ?? null);
  g.player.invuln = 0;
  g.charge = ULTIMATE.charge;
  return g;
}

describe('ships', () => {
  it('differ in speed and range, for you and for your ghosts', () => {
    const ran = (ship: ShipId) => {
      const g = new Game(1, 'medium', 'classic', { ship });
      const from = g.player.x;
      for (let i = 0; i < 20; i++) g.step(packCommand(BTN.right | BTN.fire, 0));
      const shot = g.bullets.find((b) => !b.hostile)!;
      return { far: g.player.x - from, reach: (shot.ticksLeft + shot.flown / BULLET.speed), path: g.path.ship };
    };
    const dart = ran('dart');
    for (const id of SHIP_IDS) {
      const { far, path } = ran(id);
      expect(far / dart.far, id).toBeCloseTo(SHIPS[id].speed, 1);
      expect(path).toBe(id);
    }
    expect(ran('longshot').reach).toBeGreaterThan(ran('drifter').reach);
  });

  it('replay exactly, whichever you fly', () => {
    for (const ship of SHIP_IDS) {
      const { game, log } = playBot(5, 4, false, 'medium', 'classic', { ship });
      expect(hashGame(replayRun(log)), ship).toBe(hashGame(game));
    }
  });
});

describe('ultimates', () => {
  it('Decoy draws fire, then blows up', () => {
    const g = withGhosts('drifter');
    g.step(press);
    const { x, y } = g.decoy!;
    expect(g.nearestBody(g.player.x, g.player.y)).toEqual({ x, y });
    g.player.invuln = 9999;
    let blew = false;
    for (let i = 0; i <= ULTIMATE.decoy.ticks; i++) {
      g.step(idle);
      blew ||= g.events.some((e) => e.type === 'explosion' && e.x === x && e.y === y);
    }
    expect([g.decoy, blew]).toEqual([null, true]);
  });

  it('Time stop freezes everything but you', () => {
    const g = withGhosts('longshot');
    for (let i = 0; i < 60; i++) g.step(idle);
    g.charge = ULTIMATE.charge;
    g.step(press);
    g.bullets = [bullet({ x: 100, y: 100, vx: 4, hostile: true, owner: 1, ticksLeft: 500 })]; // still in the air afterwards
    g.step(idle);
    const before = g.ghosts.map((o) => [o.x, o.y]);
    const from = g.player.x;
    const { hearts } = g.player;
    for (let i = 0; i < ULTIMATE.stop.ticks - 5; i++) g.step(packCommand(BTN.right, 0));
    expect(g.ghosts.map((o) => [o.x, o.y])).toEqual(before);
    expect([g.bullets[0]!.x, g.player.hearts]).toEqual([100, hearts]);
    expect(g.player.x).toBeGreaterThan(from);
    for (let i = 0; i < 40; i++) g.step(idle);
    expect(g.stopped).toBe(false);
    expect(g.ghosts.map((o) => [o.x, o.y])).not.toEqual(before);
  });

  it('Betrayal turns the nearest enemy, for a while', () => {
    const g = withGhosts('phantom');
    g.step(press);
    const friend = g.ghosts.find((o) => o.ally > 0)!;
    expect(friend.role).toBe('ghost');
    expect(g.canHurt(friend)).toBe(false);
    g.player.invuln = 9999;
    for (let i = 0; i <= ULTIMATE.betrayal.ticks; i++) g.step(idle);
    expect(g.ghosts.every((o) => o.ally === 0)).toBe(true);
  });

  it('Betrayal brings a copy of you if there is nobody to turn', () => {
    const g = new Game(1, 'medium', 'classic', { ship: 'phantom' });
    g.charge = ULTIMATE.charge;
    g.step(press);
    expect(g.ghosts.filter((o) => o.ally > 0).map((o) => o.role)).toEqual(['double']);
    for (let i = 0; i <= ULTIMATE.betrayal.ticks; i++) g.step(idle);
    expect(g.ghosts.some((o) => o.alive)).toBe(false);
  });
});

describe('a streak of near misses', () => {
  it('makes all points worth more, until you are hit', () => {
    const g = new Game(1);
    g.streak = STREAK.every;
    expect(g.streakBonus).toBeCloseTo(STREAK.bonus);
    g.streak = 9999;
    expect(g.streakBonus).toBe(STREAK.most);
    g.player.invuln = 0;
    g.hurtPlayer('touch', 1);
    expect([g.streak, g.streakBonus]).toEqual([0, 0]);
  });

  it('grows with every bullet that just misses you', () => {
    const g = new Game(1);
    const { x, y } = g.player;
    g.player.invuln = 0;
    const gap = PLAYER.radius + BULLET.radius + 6;
    g.bullets = Array.from({ length: STREAK.every }, () => bullet({ x: x - 60, y: y + gap, vx: 4, hostile: true, owner: 1, ticksLeft: 60 }));
    const said: number[] = [];
    for (let i = 0; i < 40; i++) {
      g.step(idle);
      for (const e of g.events) if (e.type === 'streak') said.push(e.bonus);
    }
    expect([g.streak, g.stats.streak, said]).toEqual([STREAK.every, STREAK.every, [STREAK.bonus]]);
  });
});

describe('boosters and the extra heart', () => {
  it('Head start charges your ultimate and Wide choice offers five Origins', () => {
    expect(new Game(1, 'medium', 'classic', { booster: 'headStart' }).charge).toBe(ULTIMATE.charge);
    const { game } = playBot(1, 1, false, 'medium', 'classic', { booster: 'wide' });
    const g = replayRun({ ...playBot(1, 1, false, 'medium', 'classic', { booster: 'wide' }).log, banked: false });
    expect(game.status).toBe('banked');
    expect(new Set(g.offers).size).toBe(WIDE_OFFERS);
  });

  it('work once, and only when they should', () => {
    const g = replayRun({ ...playBot(1, 2, false, 'medium', 'classic', { booster: 'reroll' }).log, banked: false });
    const before = [...g.offers];
    expect(() => new Game(1).reroll()).toThrow();
    g.reroll();
    expect(g.offers).not.toEqual(before);
    expect(g.offers.length).toBe(before.length);
    expect(g.canReroll).toBe(false);
    expect(g.canBuyHeart).toBe(g.player.hearts === 1);
    g.player.hearts = 1;
    g.buyHeart();
    g.player.hearts = 1;
    expect(g.canBuyHeart).toBe(false);
    expect(() => g.buyHeart()).toThrow();
  });

  it('replay exactly when used in the middle of a run', () => {
    let hearts = 0;
    for (const seed of [2, 3, 4, 5]) {
      const loadout = { ship: 'phantom', booster: 'reroll' } as const;
      const g = new Game(seed, 'hard', 'classic', loadout);
      const log = createRunLog(seed, 'hard', 'classic', loadout);
      while (g.status === 'playing' && g.round < 7) {
        while (g.status === 'playing') {
          // Careless until there is one heart left.
          const cmd = g.player.hearts > 1 && g.round > 1 ? idle : botCommand(g);
          recordCommand(log, cmd);
          g.step(cmd);
        }
        if (g.status !== 'roundOver') break;
        if (g.canBuyHeart) {
          hearts++;
          g.buyHeart();
          recordExtra(log, 'heart');
        }
        if (g.canReroll) {
          g.reroll();
          recordExtra(log, 'reroll');
        }
        const [pick, erase] = [g.offers[0] ?? null, g.mustErase ? g.tracks[0]!.round : null];
        g.nextRound(pick, erase);
        recordRound(log, pick, erase);
      }
      expect(hashGame(replayRun(log)), `seed ${seed}`).toBe(hashGame(g));
    }
    expect(hearts).toBeGreaterThan(0);
  });
});

describe('Obsession', () => {
  it('keeps one twist for the whole run, up to and including the boss', () => {
    for (const { id, notForBoss } of TWISTS) {
      const g = new Game(4, 'medium', 'obsession', { twist: id });
      for (let round = 1; round <= g.mode.final!; round++) {
        expect([g.round, g.status], id).toEqual([round, 'playing']);
        const rest = notForBoss && g.boss !== null;
        expect(g.twists.map((t) => t.id), `${id} in round ${round}`).toEqual(rest ? [] : [id]);
        Object.assign(g.player, { hearts: 9, invuln: 9999 });
        for (let i = 0; i < 90; i++) g.step(idle);
        g.progress = 999;
        if (g.boss) Object.assign(g.boss, { defeated: true, outro: 0 });
        g.tick = Math.max(g.tick, g.roundTicks - 1);
        if (g.status === 'playing') g.step(idle);
        if (round < g.mode.final!) g.nextRound(g.offers[0] ?? null, g.mustErase ? g.tracks[0]!.round : null);
      }
      expect([g.status, g.won], id).toEqual(['banked', true]);
    }
  });

  it('replays exactly', () => {
    for (const twist of ['swap', 'twins', 'reversal'] as const) {
      const { game, log } = playBot(3, 3, false, 'easy', 'obsession', { twist, ship: 'drifter' });
      expect(hashGame(replayRun(log)), twist).toBe(hashGame(game));
    }
  });
});

describe('Endless', () => {
  it('has no clock: an upgrade comes with the cores and everything stays where it is', () => {
    const g = new Game(2, 'medium', 'endless');
    expect(g.roundTicks).toBe(Infinity);
    for (let i = 0; i < 200; i++) {
      g.player.invuln = 99;
      g.step(idle);
    }
    g.progress = g.quota;
    g.step(idle);
    expect(g.status).toBe('roundOver');
    const { tick } = g;
    const [ghosts, cores] = [g.ghosts.map((o) => [o.x, o.y]), g.cores.map((c) => [c.x, c.y])];
    g.nextRound(g.offers[0]!);
    expect([g.round, g.tick, g.progress]).toEqual([2, tick, 0]);
    expect(g.ghosts.map((o) => [o.x, o.y])).toEqual(ghosts);
    expect(g.cores.map((c) => [c.x, c.y])).toEqual(cores);
  });

  it('sends more and tougher enemies the longer you take', () => {
    const g = new Game(2, 'medium', 'endless');
    const before = { ...g.crowd! };
    for (let i = 0; i <= PRESSURE.every; i++) {
      g.player.invuln = 99;
      g.step(idle);
    }
    expect([g.crowd!.size, g.crowd!.tough]).toEqual([before.size + 1, before.tough + 1]);
  });

  it('replays exactly, bosses made of you included', () => {
    const { game, log } = playBot(1, 7, false, 'easy', 'endless', { ship: 'longshot' });
    expect(game.round).toBeGreaterThan(5);
    expect(hashGame(replayRun(log))).toBe(hashGame(game));
  });
});
