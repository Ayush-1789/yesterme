import { describe, expect, it } from 'vitest';
import { ARENAS, ARENA_IDS, ARENA_RULES } from '../src/config/arenas';
import { ARENA, PLAYER } from '../src/config/balance';
import { DAILY_RULES } from '../src/config/daily';
import { TWISTS } from '../src/config/twists';
import { hashGame, replayRun } from '../src/replay/runLog';
import { Bumpers, Clockwork, Embers, Grinder, Wormholes } from '../src/sim/arenas';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';
import type { Place } from '../src/sim/twist';
import { playBot } from './bot';

const idle = packCommand(0, 0);
const playIn = <T extends Place>(arena: (typeof ARENA_IDS)[number], kind: new (g: Game) => T): { g: Game; place: T } => {
  const g = new Game(5, 'medium', 'classic', { arena });
  g.cores = [];
  g.player.invuln = 0;
  expect(g.arena).toBeInstanceOf(kind);
  return { g, place: g.arena as T };
};
const put = (g: Game, x: number, y: number) => Object.assign(g.player, { x, y });
const fire = (g: Game, x: number, y: number, aim: number, hostile = false) => {
  g.addBullet(x, y, aim, { hostile, owner: hostile ? 1 : 0, range: 600 });
};

describe('arenas', () => {
  it('replay exactly, and last a whole run', () => {
    for (const arena of ARENA_IDS) {
      const { game, log } = playBot(3, 4, true, 'medium', 'classic', { arena });
      expect(hashGame(replayRun(log)), arena).toBe(hashGame(game));
    }
  });

  it('pay more, and leave the fight with a boss to the boss', () => {
    for (const arena of ARENA_IDS) {
      const g = new Game(1, 'medium', 'classic', { arena });
      expect(g.multiplier).toBeCloseTo(ARENAS[arena].pay);
      expect(ARENAS[arena].pay).toBeGreaterThan(1);
      expect(g.arenaOf(5)).toBeNull();
      expect(g.arenaOf(6)).toBe(arena);
    }
  });

  it('wait in Endless until the first boss, then change after each', () => {
    const g = new Game(8, 'medium', 'endless');
    const seen = [6, 11, 16, 21, 26].map((round) => g.arenaOf(round));
    expect(g.arenaOf(4)).toBeNull();
    expect(new Set(seen).size).toBe(ARENA_IDS.length);
    expect(g.arenaOf(9)).toBe(g.arenaOf(6));
  });

  it('come to Obsession in rounds 4 and 7, never one that clashes, and never to Twist', () => {
    for (const { id: twist } of TWISTS) {
      for (let seed = 1; seed <= 6; seed++) {
        const g = new Game(seed, 'medium', 'obsession', { twist });
        for (const round of [1, 3, 10]) expect(g.arenaOf(round)).toBeNull();
        for (const round of [4, 7]) {
          const arena = g.arenaOf(round);
          if (arena) expect(ARENAS[arena].clashes).not.toContain(twist);
        }
      }
    }
    expect(new Game(1, 'medium', 'twist').arenaOf(7)).toBeNull();
  });

  it('start you where nothing can hurt you, and put no core out of reach', () => {
    for (const arena of ARENA_IDS) {
      for (let seed = 1; seed <= 12; seed++) {
        const g = new Game(seed, 'medium', 'classic', { arena });
        for (const c of g.cores) expect(g.arena!.coreFits(c.x, c.y), arena).toBe(true);
        for (let i = 0; i < 60; i++) g.step(idle);
        expect(g.player.hearts, `${arena} ${seed}`).toBe(PLAYER.hearts);
      }
    }
  });
});

describe('bumpers', () => {
  it('bounce bullets, throw you away, and burst after enough hits', () => {
    const { g, place } = playIn('bumpers', Bumpers);
    const b = place.bumpers[0]!;
    fire(g, b.x - b.radius - 40, b.y, 0);
    for (let i = 0; i < 8; i++) g.step(idle);
    expect(g.bullets.some((o) => o.vx < 0)).toBe(true);
    expect(b.hits).toBe(1);
    put(g, b.x + b.radius + 4, b.y);
    g.step(idle);
    expect(g.player.pushX).toBeGreaterThan(5);
    b.hits = ARENA_RULES.bumpers.hits - 1;
    put(g, 640, 690);
    g.bullets = [];
    fire(g, b.x - b.radius - 40, b.y, 0);
    for (let i = 0; i < 8; i++) g.step(idle);
    expect(b.fuse).toBeGreaterThan(0);
    for (let i = 0; i < ARENA_RULES.bumpers.warn; i++) g.step(idle);
    expect(g.bullets.filter((o) => o.hostile).length).toBe(ARENA_RULES.bumpers.bullets);
  });
});

describe('wormholes', () => {
  it('turn one shot into three on the other side, once', () => {
    const { g, place } = playIn('wormholes', Wormholes);
    const [from, to] = place.mouths;
    fire(g, from!.x - 60, from!.y, 0);
    for (let i = 0; i < 12; i++) g.step(idle);
    expect(g.bullets.length).toBe(3);
    for (const b of g.bullets) expect(Math.hypot(b.x - to!.x, b.y - to!.y)).toBeLessThan(200);
  });

  it('carry you across and do not take you straight back', () => {
    const { g, place } = playIn('wormholes', Wormholes);
    const at = place.mouths[2]!;
    put(g, at.x, at.y);
    g.step(idle);
    const out = place.mouths[3]!;
    expect(Math.hypot(g.player.x - out.x, g.player.y - out.y)).toBeLessThan(12);
    g.step(idle);
    expect(Math.hypot(g.player.x - out.x, g.player.y - out.y)).toBeLessThan(12);
  });
});

describe('clockwork', () => {
  it('cuts you, lets a dash through, and turns around when it strikes', () => {
    const { g, place } = playIn('clockwork', Clockwork);
    for (let i = 0; i < 70; i++) g.step(idle);
    const hand = place.hands[0]!;
    const a = (hand.at / 1024) * Math.PI * 2;
    put(g, 640 + Math.cos(a) * 250, 360 + Math.sin(a) * 250);
    g.player.invuln = 0;
    g.step(idle);
    expect(g.lastHurt?.how).toBe('hand');
    const { way } = place;
    put(g, 40, 40);
    for (let i = 0; i < ARENA_RULES.clockwork.strikes; i++) g.step(idle);
    expect(place.way).toBe(-way);
  });
});

describe('embers', () => {
  it('burn where you were, but not under you, and leave a gap where you dash', () => {
    const { g, place } = playIn('embers', Embers);
    put(g, 200, 360);
    for (let i = 0; i < 90; i++) g.step(packCommand(BTN.right, 0));
    expect(g.player.hearts).toBe(PLAYER.hearts);
    expect(place.embers.length).toBeGreaterThan(8);
    const before = place.embers.length;
    g.step(packCommand(BTN.right | BTN.dash, 0));
    for (let i = 0; i < 6; i++) g.step(packCommand(BTN.right, 0));
    expect(place.embers.length).toBeLessThanOrEqual(before + 1);
    const old = place.embers.find((e) => e.age > ARENA_RULES.embers.lights + 5)!;
    put(g, old.x, old.y);
    g.player.invuln = 0;
    g.player.dashTicks = 0;
    g.step(idle);
    expect(g.lastHurt?.how).toBe('embers');
  });
});

describe('grinder', () => {
  it('carries you and the cores to its teeth', () => {
    const { g, place } = playIn('grinder', Grinder);
    put(g, 640, 100);
    for (let i = 0; i < 60; i++) g.step(idle);
    expect(g.player.x).toBeGreaterThan(690);
    expect(place.laneWay(0)).toBe(-place.laneWay(1));
    put(g, ARENA.w - 30, 100);
    g.player.invuln = 0;
    g.step(idle);
    expect(g.lastHurt?.how).toBe('grinder');
  });
});

describe('daily rules', () => {
  it('all make a run that replays exactly', () => {
    for (const { id: rule } of DAILY_RULES) {
      const { game, log } = playBot(4, 2, true, 'medium', 'classic', { rule });
      expect(hashGame(replayRun(log)), rule).toBe(hashGame(game));
    }
  });

  it('change what they say', () => {
    const start = (rule: (typeof DAILY_RULES)[number]['id']) => new Game(4, 'medium', 'classic', { rule });
    expect(start('double').player.hearts).toBe(2);
    expect(start('lastheart').player).toMatchObject({ hearts: 1, upgrades: ['shield'] });
    expect(start('heavyweight').player.upgrades).toEqual(['heavy']);
    expect(start('inEmbers').arena).toBeInstanceOf(Embers);
    const two = replayRun({ ...playBot(4, 1, true, 'medium', 'classic', { rule: 'twofold' }).log, banked: false });
    const pick = two.offers[0]!;
    two.nextRound(pick);
    expect(two.player.upgrades).toEqual([pick, pick]);
  });
});
