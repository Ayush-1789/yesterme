import { describe, expect, it } from 'vitest';
import { ARENA, PLAYER, ROUND } from '../src/config/balance';
import { BRAIN, OWNER, type EnemyId } from '../src/config/enemies';
import { TWIST, type TwistId } from '../src/config/twists';
import { addEnemy } from '../src/sim/enemies';
import { BTN, packCommand } from '../src/sim/command';
import { Game, type Core } from '../src/sim/game';
import type { Twist } from '../src/sim/twist';
import { BlackHole, Blackout, Lasers, Lava, Shrink, gapAim } from '../src/sim/twistsArena';
import { Mirror, Rewind, Swap } from '../src/sim/twistsGhosts';
import { HotCore, OneBullet } from '../src/sim/twistsRules';
import { bullet } from './bullet';

const [RIGHT, HALF] = [0, 512];
const fire = (aim = RIGHT) => packCommand(BTN.fire, aim);

/** An empty arena with one twist, you in the middle, and nothing protecting you. */
function arena(id: TwistId): Game {
  const g = new Game(5, 'medium', 'twist');
  g.twistOffers = [[id]];
  g.chooseTwist(0);
  g.surprises = null;
  g.crowd = null;
  g.arrivals = [];
  g.ghosts = [];
  g.cores = [];
  place(g, ARENA.w / 2, ARENA.h / 2);
  g.player.invuln = 0;
  return g;
}

/** A ghost round after two rounds in which you stood still and fired to the right. */
function haunted(id: TwistId): Game {
  const g = new Game(5, 'medium', 'twist');
  while (g.round < 3) {
    g.twistOffers = [[g.round === 1 ? 'lava' : 'bounce']];
    g.chooseTwist(0);
    Object.assign(g, { twists: [], crowd: null, arrivals: [], ghosts: [] });
    g.laws.bounces = 0;
    place(g, 200, 200 * g.round);
    while (g.status === 'playing') g.step(fire());
    g.player.hearts = 3;
    g.nextRound(g.offers[0] ?? null);
  }
  g.twistOffers = [[id]];
  g.chooseTwist(0);
  g.surprises = null;
  g.cores = [];
  g.player.invuln = 0;
  return g;
}

function place(g: Game, x: number, y: number): void {
  Object.assign(g.player, { x, y });
  g.mirrorTwin();
}
const run = (g: Game, ticks: number, cmd = 0) => {
  for (let i = 0; i < ticks && g.status === 'playing'; i++) g.step(cmd);
};
const the = <T extends Twist>(g: Game, kind: new (game: Game) => T): T => g.twists.find((t) => t instanceof kind) as T;
const core = (x: number, y: number, team?: 0 | 1): Core => ({ x, y, hp: 1, bornTick: 0, bladeReady: 0, team });
const lost = (g: Game) => PLAYER.hearts - g.player.hearts;

describe('twists of the arena', () => {
  it('Blackout hides mines that explode when you come close', () => {
    const g = arena('blackout');
    run(g, 1);
    const mine = g.bombs[0]!;
    expect(g.bombs).toHaveLength(TWIST.blackout.mines);
    expect(g.sees(mine.x, mine.y)).toBe(false);
    run(g, 60);
    Object.assign(mine, { x: g.player.x + 40, y: g.player.y });
    expect(g.sees(mine.x, mine.y)).toBe(true);
    run(g, 5);
    expect(lost(g)).toBe(0); // there is time to get away
    run(g, 60);
    expect([lost(g), g.lastHurt?.how]).toEqual([1, 'mine']);
  });

  it('Blackout shows where cores are only for a moment', () => {
    const g = arena('blackout');
    g.cores = [core(100, 100)];
    run(g, 30);
    expect(the(g, Blackout).glows[0]).toMatchObject({ x: 100, y: 100 });
  });

  it('Shrinking arena hurts at the walls, eats cores, and is pushed back by you', () => {
    const g = arena('shrink');
    const walls = the(g, Shrink);
    walls.closed = 0.5;
    g.cores = [core(20, 20)];
    run(g, 1);
    expect(g.cores.some((c) => c.x === 20)).toBe(false);
    expect(g.progress).toBe(0);
    const before = walls.closed;
    walls.smashed();
    expect(walls.closed).toBeLessThan(before);
    run(g, 1);
    place(g, g.field.x0, 300);
    run(g, 1);
    expect([lost(g), g.lastHurt?.how]).toEqual([1, 'walls']);
  });

  it('Laser grid warns first, then hurts everywhere but in the gap', () => {
    for (const [offset, hurts] of [[0, 0], [TWIST.lasers.gap, 1]] as const) {
      const g = arena('lasers');
      const beam = { upright: true, at: g.player.x - 60, way: 1 as const, gap: g.player.y + offset, warn: 30 };
      the(g, Lasers).beams = [beam];
      run(g, 30);
      expect([beam.at, lost(g)]).toEqual([g.player.x - 60, 0]);
      run(g, 40);
      expect(beam.at).toBeGreaterThan(g.player.x);
      expect(lost(g)).toBe(hurts);
    }
  });

  it('Lava floor flashes, then burns you and the cores on it', () => {
    const g = arena('lava');
    const lava = the(g, Lava);
    lava.tiles.fill(20);
    g.cores = [core(300, 300)];
    run(g, 19);
    expect([lost(g), g.cores.length]).toEqual([0, 1]);
    run(g, 2);
    expect([lost(g), g.lastHurt?.how, g.progress]).toEqual([1, 'lava', 0]);
    expect(g.cores.some((c) => c.x === 300)).toBe(false);
  });

  it('Black hole takes a heart, and close up you need two dashes to get away', () => {
    const escapes = (dashes: number) => {
      const g = arena('hole');
      const hole = the(g, BlackHole);
      place(g, hole.x + TWIST.hole.mouth + 12, hole.y);
      let left = dashes;
      for (let i = 0; i < 240; i++) {
        const dash = left > 0 && g.player.dashCooldown === 0;
        if (dash) left--;
        g.step(packCommand(BTN.right | (dash ? BTN.dash : 0), RIGHT));
        if (lost(g) > 0) return false;
      }
      return true;
    };
    expect([escapes(0), escapes(1), escapes(2)]).toEqual([false, false, true]);
  });

  it('Double bounce lets bullets bounce twice, slower each time, and then hit you', () => {
    const g = arena('bounce');
    place(g, 100, 300);
    g.step(fire(HALF));
    const b = g.bullets[0]!;
    const speed = Math.abs(b.vx);
    run(g, 5);
    expect(lost(g)).toBe(0);
    let slowest = speed;
    for (let i = 0; i < 60 && lost(g) === 0; i++) {
      g.step(0);
      slowest = Math.min(slowest, Math.abs(b.vx));
    }
    expect([lost(g), g.lastHurt?.how]).toEqual([1, 'own']);
    expect(slowest).toBeLessThan(speed);
  });
});

describe('twists of your ship', () => {
  it('One bullet has to be fetched before you can fire again', () => {
    const g = arena('oneBullet');
    const one = the(g, OneBullet);
    run(g, 90, fire());
    expect(g.player.shots).toBe(1);
    expect(one.loose).not.toBeNull();
    place(g, one.loose!.x, one.loose!.y);
    run(g, 1);
    expect(one.loaded).toBe(true);
  });

  it('One bullet follows your shot, not one you caught and threw', () => {
    const g = arena('oneBullet');
    const one = the(g, OneBullet);
    const thrown = bullet({ x: 200, y: 200, vx: 0, ticksLeft: 999, damage: 99 });
    Object.assign(thrown, { thrown: true, build: g.player.build });
    g.bullets = [thrown];
    run(g, 90, fire());
    expect(g.bullets).toContain(thrown);
    expect(one.loose?.x).toBeGreaterThan(ARENA.w / 2);
  });

  it('One bullet never ends up where a black hole would swallow you', () => {
    const g = new Game(5, 'medium', 'twist');
    g.twistOffers = [['oneBullet', 'hole']];
    g.chooseTwist(0);
    Object.assign(g, { surprises: null, crowd: null, arrivals: [], ghosts: [], cores: [] });
    const [one, hole] = [the(g, OneBullet), the(g, BlackHole)];
    for (let i = 0; i < 300 && !one.loose; i++) {
      place(g, hole.x - 330, hole.y);
      g.step(fire());
    }
    expect(one.loose).not.toBeNull();
    hole.ring = TWIST.hole.most;
    run(g, 1);
    expect(Math.hypot(one.loose!.x - hole.x, one.loose!.y - hole.y)).toBeGreaterThan(hole.ring);
  });

  it('A black hole keeps cores from far out inside the arena', () => {
    const g = arena('hole');
    place(g, 60, 60);
    const far = core(ARENA.w / 2 - 10, 20);
    g.cores = [far];
    for (let i = 0; i < 600; i++) {
      g.player.invuln = 9;
      g.step(0);
      expect(far.y).toBeGreaterThan(19);
      expect(far.y).toBeLessThan(ARENA.h - 19);
    }
  });

  it('A core that is already gone takes no other core with it', () => {
    const g = arena('bounce');
    const [gone, here] = [core(300, 300), core(600, 300)];
    g.cores = [here];
    g.damageCore(gone, 999);
    expect([g.cores.includes(here), g.progress]).toEqual([true, 0]);
  });

  it('One bullet is what a Thief goes for, and it drops it when it dies', () => {
    const g = arena('oneBullet');
    const one = the(g, OneBullet);
    run(g, 90, fire());
    const { x, y } = one.loose!;
    const thief = addEnemy(g, 'thief', x, y);
    run(g, 5);
    expect([thief.npc.carrying, one.loose!.taken]).toEqual(['bullet', true]);
    g.damageGhost(thief, 99);
    expect(one.loose!.taken).toBe(false);
  });

  it('Frozen time stops everything but the clock while you stand still', () => {
    const g = arena('frozen');
    addEnemy(g, 'chaser', 100, 100);
    g.bullets = [bullet({ x: 200, y: 200, vx: 3, hostile: true, ticksLeft: 99 })];
    const chaser = g.ghosts[0]!;
    run(g, 20);
    expect([chaser.x, g.bullets[0]!.x, g.tick]).toEqual([100, 200, 20]);
    run(g, 5, packCommand(BTN.up, 0));
    expect(chaser.x).not.toBe(100);
    expect(g.bullets[0]!.x).toBeGreaterThan(200);
  });

  it('Hot core explodes in your hands unless you keep hitting something', () => {
    const g = arena('hotCore');
    const hot = the(g, HotCore);
    run(g, TWIST.hotCore.fuse - 30);
    expect(lost(g)).toBe(0);
    g.cores = [core(g.player.x + 120, g.player.y)];
    run(g, 20, fire());
    expect(g.progress).toBe(1);
    expect(hot.fuse).toBeGreaterThan(60);
    run(g, TWIST.hotCore.fuse + 5);
    expect([lost(g), g.lastHurt?.how]).toEqual([1, 'hotCore']);
  });

  it('No guns: a dash smashes a core through the gap, and the spikes hurt', () => {
    for (const [side, smashed, hurt] of [[0, 1, 0], [HALF, 0, 1]] as const) {
      const g = arena('noGuns');
      g.cores = [core(g.player.x + 90, g.player.y)];
      const c = g.cores[0]!;
      // Turn the core until the gap faces you, or away from you, when you arrive.
      while (Math.abs(((gapAim(c, 5) - HALF - side) & 1023) - 512) < 490) c.bornTick--;
      g.step(fire());
      run(g, 12);
      expect([g.bullets.length, g.progress, lost(g)], `gap ${side}`).toEqual([0, smashed, hurt]);
    }
  });

  it('Twins share hearts, and each smashes only its own cores', () => {
    const g = arena('twins');
    place(g, 300, 300);
    const twin = g.twin!;
    expect([twin.x, twin.y]).toEqual([ARENA.w - 300, 300]);
    g.cores = [core(300, 200, 1), core(twin.x, 200, 1)];
    g.step(fire(768));
    run(g, 40);
    expect(g.stats.cores).toBe(1);
    g.bullets = [bullet({ x: twin.x, y: twin.y, hostile: true, owner: 1 })];
    run(g, 1);
    expect(lost(g)).toBe(1);
  });

  it('Hunted: nothing kills the Hunter, a mine stuns it, and cores make it faster', () => {
    const g = arena('hunted');
    run(g, 1);
    const hunter = addEnemy(g, 'hunter', 100, 100);
    g.bullets = [bullet({ x: 100, y: 100, damage: 999 })];
    run(g, 1);
    expect([hunter.alive, g.bullets.length]).toEqual([true, 0]);
    const speed = () => {
      const { x, y } = hunter;
      run(g, 1);
      return Math.hypot(hunter.x - x, hunter.y - y);
    };
    const calm = speed();
    g.hunted = 20;
    expect(speed()).toBeGreaterThan(calm);
    g.bombs = [];
    g.addBomb('mine', hunter.x, hunter.y, OWNER.enemies, { radius: 92, lasting: true });
    g.bombs[0]!.age = 99; // armed
    g.hunted = 0;
    run(g, TWIST.mines.fuse + 2);
    expect(hunter.npc.phase).toBe('stunned');
    // Harmless while it lasts.
    place(g, hunter.x, hunter.y);
    run(g, 2);
    expect(lost(g)).toBe(0);
  });
});

describe('twists of your ghosts', () => {
  it('Mirror flies on the other side and shoots back when you shoot', () => {
    const g = haunted('mirror');
    place(g, 200, 150);
    run(g, TWIST.mirror.first + 2);
    const { ghost } = the(g, Mirror);
    expect([ghost!.x, ghost!.y]).toEqual([ARENA.w - 200, ARENA.h - 150]);
    g.bullets = [];
    run(g, 20);
    expect(g.bullets.filter((b) => b.owner === OWNER.mirror)).toHaveLength(0);
    run(g, 5, fire());
    expect(g.bullets.some((b) => b.hostile && b.owner === OWNER.mirror)).toBe(true);
  });

  it('Rewind plays your rounds from the end, with the bullets flying back', () => {
    const g = haunted('rewind');
    const ghost = g.ghosts[0]!;
    g.step(0);
    expect(ghost.x).toBeCloseTo(ghost.track!.x[ROUND.ticks - 1]!);
    expect(the(g, Rewind)).toBeDefined();
    let back = 0;
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      g.player.hearts = 3;
      g.step(0);
      // They were fired to the right.
      back += g.bullets.filter((b) => b.hostile && b.vx < 0).length;
      expect(g.bullets.some((b) => b.hostile && b.vx > 0)).toBe(false);
    }
    expect(back).toBeGreaterThan(0);
  });

  it('Swap puts you where the ghost was, and the others fire there', () => {
    const g = haunted('swap');
    const [victim, other] = g.ghosts;
    run(g, 1);
    const { x, y } = victim!;
    g.damageGhost(victim!, 99);
    expect([g.player.x, g.player.y]).toEqual([x, y]);
    expect(the(g, Swap).volleys).toHaveLength(1);
    g.bullets = [];
    let aimed = false;
    for (let i = 0; i <= TWIST.swap.after; i++) {
      g.step(0);
      aimed ||= g.bullets.some((b) => b.owner === other!.round && Math.abs(b.vy) > 1);
    }
    expect(aimed).toBe(true);
  });

  it('Echo follows three seconds behind you and takes your cores', () => {
    const g = haunted('echo');
    g.ghosts = [];
    place(g, 640, 600);
    run(g, TWIST.echo.delay - 1, fire(768));
    expect(g.ghosts).toHaveLength(0);
    g.cores = [core(640, 480)];
    g.bullets = [];
    place(g, 100, 100);
    let taken = 0;
    for (let i = 0; i < 60; i++) {
      g.step(0);
      taken += g.events.filter((e) => e.type === 'coreTaken').length;
    }
    expect(g.ghosts[0]).toMatchObject({ round: OWNER.echo, alive: true });
    expect([taken, g.progress]).toEqual([1, 0]);
  });

  it('Role reversal: you lose a heart if your past self gets its cores, and none if it does not', () => {
    for (const [reached, hearts] of [[true, 2], [false, 3]] as const) {
      const g = haunted('reversal');
      expect(g.laws.reversed).toBe(true);
      g.player.invuln = 9999;
      if (reached) g.progress = g.quota;
      else g.tick = g.roundTicks - 1;
      g.step(0);
      expect([g.status, g.met, g.player.hearts]).toEqual(['roundOver', !reached, hearts]);
    }
  });
});

describe('enemies', () => {
  /** An Endless arena with one enemy and nobody else on the way. */
  function duel(kind: EnemyId, x: number, y: number) {
    const g = new Game(5, 'medium', 'endless');
    Object.assign(g, { crowd: null, arrivals: [], ghosts: [], cores: [] });
    place(g, 640, 360);
    g.player.invuln = 0;
    const e = addEnemy(g, kind, x, y);
    return { g, e };
  }

  it('Chaser runs at you, and touching it hurts', () => {
    const { g, e } = duel('chaser', 440, 360);
    run(g, 90);
    expect([lost(g), g.lastHurt]).toEqual([1, { how: 'touch', owner: e.round }]);
  });

  it('Sniper aims at you, holds still, then fires one fast shot', () => {
    const { g, e } = duel('sniper', 240, 360);
    while (e.npc.phase !== 'aim') g.step(0);
    run(g, BRAIN.sniper.aim - BRAIN.sniper.lock + 2);
    const { aim } = e;
    place(g, 640, 200);
    run(g, BRAIN.sniper.lock - 4);
    expect([e.aim, g.bullets.length]).toEqual([aim, 0]);
    run(g, 4);
    expect(g.bullets).toHaveLength(1);
    expect(Math.abs(g.bullets[0]!.vx)).toBeGreaterThan(g.bulletSpeed(true) * 1.5);
  });

  it('Splitter breaks into two that do not break again', () => {
    const { g, e } = duel('splitter', 200, 200);
    g.damageGhost(e, 99);
    const halves = g.ghosts.filter((x) => x.alive);
    expect(halves.map((x) => x.npc!.small)).toEqual([true, true]);
    halves.forEach((h) => g.damageGhost(h, 99));
    expect(g.ghosts.some((x) => x.alive)).toBe(false);
  });

  it('Thief takes a core away, and gives it back if you kill it', () => {
    const { g, e } = duel('thief', 300, 300);
    g.cores = [core(320, 300)];
    run(g, 20);
    expect([e.npc.carrying, g.cores.length]).toEqual(['core', 0]);
    g.damageGhost(e, 99);
    expect(g.progress).toBe(4);

    const other = duel('thief', 100, 300);
    other.g.cores = [core(110, 300)];
    run(other.g, 90);
    expect([other.e.alive, other.g.progress]).toEqual([false, 0]);
    expect(other.g.cores).toHaveLength(1); // a new one, somewhere else
  });

  it('Shielder stops shots from the front only', () => {
    for (const [from, hurt] of [[-40, true], [40, false]] as const) {
      const { g, e } = duel('shielder', 300, 360); // looks right, at you
      g.bullets = [bullet({ x: 300 + from, y: 360, vx: -Math.sign(from) * 8, aim: from < 0 ? RIGHT : HALF, ticksLeft: 20 })];
      run(g, 8);
      expect(e.hp < e.maxHp).toBe(hurt);
    }
  });

  it('Shielder loses its shield after a few hits from the front, bit by bit', () => {
    const { g, e } = duel('shielder', 300, 360);
    const said: string[] = [];
    let hits = 0;
    while (e.npc.shield > 0 && hits < 20) {
      Object.assign(e, { x: 300, y: 360, aim: RIGHT });
      g.bullets = [bullet({ x: 340, y: 360, vx: -8, aim: HALF, ticksLeft: 20 })];
      const before = e.npc.shield;
      for (let i = 0; i < 8 && e.npc.shield === before; i++) {
        g.step(0);
        said.push(...g.events.map((o) => o.type).filter((t) => t.startsWith('shield')));
      }
      hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(4);
    expect(hits).toBeLessThanOrEqual(7);
    expect(e.hp).toBe(e.maxHp);
    expect(said).toEqual([...Array(hits - 1).fill('shieldWorn'), 'shieldBroken']);
    Object.assign(e, { x: 300, y: 360, aim: RIGHT });
    g.bullets = [bullet({ x: 340, y: 360, vx: -8, aim: HALF, ticksLeft: 20 })];
    run(g, 8);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('Lurker waits until you are near, rears up, then lunges where you were', () => {
    const { g, e } = duel('lurker', 640 - BRAIN.lurker.sight + 10, 360);
    run(g, 1);
    expect(e.npc.phase).toBe('aim');
    const { x } = e;
    place(g, 640, 200);
    run(g, BRAIN.lurker.warn - 1);
    expect(e.x).toBe(x);
    run(g, BRAIN.lurker.lunge);
    expect(e.x).toBeGreaterThan(x + 200);
    expect(lost(g)).toBe(0);
  });

  it('never turn up without a warning, nor right beside you', () => {
    const g = new Game(5, 'medium', 'endless');
    const near = (a: { x: number; y: number }) => Math.hypot(a.x - g.player.x, a.y - g.player.y);
    g.ghosts.forEach((e) => expect(near(e)).toBeGreaterThan(200));
    g.ghosts = [];
    let warned = 0;
    for (let i = 0; i < 400; i++) {
      g.player.hearts = 3;
      g.step(0);
      warned = Math.max(warned, g.arrivals.length);
      if (g.events.some((e) => e.type === 'arrived')) expect(warned).toBeGreaterThan(0);
    }
    expect(g.ghosts.length).toBeGreaterThan(0);
  });
});
