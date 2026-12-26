import { describe, expect, it } from 'vitest';
import { ARENA, BOSS, PLAYER, SCORE, ULTIMATE, UPGRADE, isBossRound, quotaFor } from '../src/config/balance';
import { BTN, packCommand } from '../src/sim/command';
import { Game, type Bullet, type Ghost } from '../src/sim/game';
import { bullet } from './bullet';

const FIRE = packCommand(BTN.fire, 0);

const finish = (game: Game, cmd = 0) => {
  while (game.status === 'playing') {
    game.player.hearts = 3;
    game.step(cmd);
  }
};

/** Plays idle rounds up to the start of this one. */
const at = (round: number, cmd = 0): Game => {
  const game = new Game(3);
  while (game.round < round) {
    finish(game, cmd);
    game.player.hearts = 3;
    game.nextRound(null, null);
  }
  return game;
};

const shot = (g: { x: number; y: number }, damage: number, hostile = false): Bullet =>
  bullet({ x: g.x, y: g.y, ticksLeft: 3, hostile, damage });

const heartOf = (game: Game): Ghost => game.boss!.heart;

/** Steps, unharmed, until the boss is in this move and the test says stop. */
const runTo = (game: Game, done: () => boolean, cmd = 0) => {
  for (let i = 0; !done(); i++) {
    if (i > 3000) throw new Error('never happened');
    game.player.hearts = 3;
    game.step(cmd);
  }
};

const breakSelves = (game: Game) => {
  for (const g of game.ghosts) {
    if (g.role !== 'self') continue;
    while (g.alive) {
      game.player.hearts = 3;
      game.bullets.push(shot(g, 999));
      game.step(0);
    }
  }
};

const beat = (game: Game) => {
  breakSelves(game);
  const heart = heartOf(game);
  while (!game.boss!.defeated) {
    game.player.hearts = 3;
    game.bullets.push(shot(game.boss!.shadow ?? heart, 9999));
    game.step(0);
  }
};

describe('round plan', () => {
  it('puts bosses every fifth round and a rising quota on the rest', () => {
    expect([1, 4, 5, 9, 10, 11, 15].map(isBossRound)).toEqual([false, false, true, false, true, false, true]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(quotaFor)).toEqual([13, 18, 22, 27, 0, 30, 33, 37, 40, 0]);
  });

  it('caps ghosts by dropping the oldest', () => {
    expect(at(10).tracks.map((t) => t.round)).toEqual([1, 2, 3, 4, 6, 7, 8, 9]);
    const easy = new Game(3, 'easy');
    while (easy.round < 9) {
      finish(easy);
      easy.player.hearts = 3;
      easy.nextRound(null, null);
    }
    expect(easy.tracks.map((t) => t.round)).toEqual([2, 3, 4, 6, 7, 8]);
  });
});

describe('boss', () => {
  it('is made of your ghosts, has no cores and leaves no ghost behind', () => {
    const game = at(5);
    expect(game.ghosts.map((g) => [g.role, g.round])).toEqual(
      [['self', 1], ['self', 2], ['self', 3], ['self', 4], ['heart', 0]],
    );
    expect(game.cores).toEqual([]);
    expect(game.roundTicks).toBe(50 * 60);
    finish(game);
    expect(game.tracks.length).toBe(4);
  });

  it('shields its heart until every self is broken', () => {
    const game = at(5);
    const heart = heartOf(game);
    game.bullets.push(shot(heart, 50));
    game.step(0);
    expect(heart.hp).toBe(heart.maxHp);
    expect(game.events.some((e) => e.type === 'blocked')).toBe(true);
    breakSelves(game);
    expect(game.boss!.exposedAt).toBeGreaterThanOrEqual(0);
    game.bullets.push(shot(heart, 50));
    game.step(0);
    expect(heart.hp).toBe(heart.maxHp - 50);
  });

  it('takes turns shooting at you, even if you never fired', () => {
    for (const cmd of [0, FIRE]) {
      const game = at(5, cmd);
      const { boss, player: p } = game;
      const shooters = new Set<number>();
      let shots = 0;
      while (game.tick < 1500) {
        p.hearts = 3;
        game.step(0);
        if (boss!.move !== 'turns' || !boss!.active) continue;
        for (const e of game.events) {
          if (e.type !== 'shot') continue;
          expect(game.tick).toBeGreaterThanOrEqual(BOSS.graceTicks);
          shots++;
          shooters.add(boss!.active.round);
          if (boss!.turnEnds - game.ghostTime > BOSS.turnTicks - 50) continue; // still turning
          // Up close you can outrun its turning, and that is fair.
          if (Math.hypot(p.x - boss!.active.x, p.y - boss!.active.y) < 150) continue;
          const toYou = Math.atan2(p.y - boss!.active.y, p.x - boss!.active.x);
          expect(Math.cos((e.aim / 1024) * Math.PI * 2 - toYou)).toBeGreaterThan(0.95);
        }
      }
      expect(shooters).toEqual(new Set([1, 2, 3, 4]));
      expect(shots).toBeGreaterThan(6);
    }
  });

  it('cycles through all its moves, shielded and exposed', () => {
    const game = at(5);
    const seen = (ticks: number) => {
      const moves = new Set<string>();
      for (let i = 0; i < ticks; i++) {
        game.player.hearts = 3;
        game.step(0);
        moves.add(game.boss!.move);
      }
      return moves;
    };
    expect(seen(1300)).toEqual(new Set(BOSS.shieldedMoves));
    breakSelves(game);
    expect(seen(1100)).toEqual(new Set(BOSS.exposedMoves));
  });

  it('charge locks its line, reaches the wall, then takes double damage', () => {
    const game = at(5);
    const { boss, player: p } = game;
    runTo(game, () => boss!.move === 'charge' && game.ghostTime - boss!.moveStart > BOSS.charge.warn - BOSS.charge.lock + 1);
    const locked = boss!.chargeAim;
    [p.x, p.y] = [ARENA.w - p.x, ARENA.h - p.y];
    let warned = 0;
    runTo(game, () => {
      if (!game.events.some((e) => e.type === 'bossRam') && !game.bossStunned) warned++;
      return game.bossStunned;
    });
    expect(warned).toBeGreaterThan(20);
    expect(boss!.chargeAim).toBe(locked);
    const m = BOSS.charge.wallMargin;
    const { x, y } = boss!.heart;
    expect(x === m || y === m || x === ARENA.w - m || y === ARENA.h - m).toBe(true);
    const g = boss!.selves[0]!;
    game.bullets.push(shot(g, 3));
    game.step(0);
    expect(g.maxHp - g.hp).toBe(6);
  });

  it.each([0, 1, 2])('scatter: the ghosts stay where the lines say, away from you, and shoot in turn (%i)', (way) => {
    const game = at(5, packCommand(BTN.fire | [BTN.right, BTN.left, BTN.down][way]!, 300));
    const { boss, player: p } = game;
    runTo(game, () => boss!.move === 'scatter' && game.ghostTime > boss!.moveStart);
    const g = boss!.selves[1]!;
    const spots = boss!.spots.map((s) => ({ ...s }));
    expect(g.flying).toBe(true);
    const home = { x: p.x, y: p.y };
    [p.x, p.y, p.invuln, p.hearts] = [g.x, g.y, 0, 3];
    game.bullets = [];
    game.step(0);
    expect(p.hearts).toBe(3);
    [p.x, p.y] = [home.x, home.y];
    runTo(game, () => !g.flying);
    game.bullets = [];
    let shots = 0;
    for (let i = 0; i < BOSS.scatter.hold - 2; i++) {
      p.hearts = 3;
      game.events.length = 0;
      game.step(0);
      const fired = game.events.filter((e) => e.type === 'shot' && e.hostile).length;
      expect(fired).toBeLessThan(2);
      shots += fired;
      boss!.selves.forEach((s, n) => expect(Math.hypot(s.x - spots[n]!.x, s.y - spots[n]!.y)).toBeLessThan(30));
    }
    expect(shots).toBe(Math.ceil((BOSS.scatter.hold - BOSS.scatter.wait) / BOSS.scatter.shotGap));
    runTo(game, () => boss!.move !== 'scatter');
    game.step(0);
    expect(Math.hypot(g.x - boss!.heart.x, g.y - boss!.heart.y)).toBeCloseTo(BOSS.orbit, 5);
  });

  it('pays out: a heart, an erased ghost, an upgrade, and points', () => {
    const game = at(5);
    beat(game);
    const { score } = game;
    expect(score).toBe((4 * SCORE.bossSelf + SCORE.bossHeart) * 3);
    game.player.hearts = 1;
    while (game.status === 'playing') game.step(0);
    expect(game.tick).toBeLessThan(game.roundTicks);
    expect(game.player.hearts).toBe(2);
    expect(game.offers.length).toBe(UPGRADE.offers);
    expect(() => game.nextRound(game.offers[0]!, null)).toThrow();
    expect(() => game.nextRound(game.offers[0]!, 9)).toThrow();
    game.nextRound(game.offers[0]!, 2);
    expect(game.ghosts.map((g) => g.round)).toEqual([1, 3, 4]);
    expect(game.won).toBe(false);
  });

  it('cannot kill you once it is beaten', () => {
    const game = at(5);
    beat(game);
    game.player.hearts = 1;
    while (game.status === 'playing') {
      game.bullets.push(shot(game.player, 2, true));
      game.step(0);
    }
    expect(game.status).toBe('roundOver');
  });

  it('comes back in round 10 as your shadow, a few seconds behind you', () => {
    const game = at(10);
    const p = game.player;
    const path: [number, number][] = [];
    const go = () => {
      p.hearts = 3;
      const turn = [BTN.right, BTN.down, BTN.left, BTN.up][Math.floor(game.tick / 50) % 4]!;
      game.step(packCommand(turn, 0));
      path.push([p.x, p.y]);
    };
    while (game.tick < 300) go();
    const before = game.roundTicks;
    for (const g of [...game.boss!.selves, game.boss!.heart]) {
      while (g.alive) {
        game.bullets.push(shot(g, 9999));
        go();
      }
    }
    const shadow = game.boss!.shadow!;
    expect(game.boss!.defeated).toBe(false);
    expect(game.roundTicks).toBe(before + BOSS.shadow.extraTicks);
    while (shadow.flying) go();
    for (let i = 0; i < 200; i++) {
      go();
      const now = path.length - 1;
      const then = now - BOSS.shadow.delay;
      expect([shadow.x, shadow.y]).toEqual([game.path.x[then], game.path.y[then]]);
    }
    while (shadow.alive) {
      game.bullets.push(shot(shadow, 9999));
      go();
    }
    expect(game.boss!.defeated).toBe(true);
  });

  it('never heals past the maximum, and beating round 10 wins', () => {
    const game = at(10);
    beat(game);
    while (game.status === 'playing') game.step(0);
    expect(game.player.hearts).toBe(PLAYER.hearts);
    expect([game.won, game.status]).toEqual([true, 'banked']);
    expect(game.finalScore).toBe(game.score);
  });

  it('ends the run in round 10 even if it got away, without a win', () => {
    const game = at(10);
    finish(game);
    expect([game.won, game.status]).toEqual([false, 'banked']);
  });

  it('costs a heart if time runs out, and keeps every ghost', () => {
    const game = at(5);
    while (game.status === 'playing') {
      game.player.invuln = 9;
      game.step(0);
    }
    expect([game.player.hearts, game.met, game.mustErase, game.offers]).toEqual([2, false, false, []]);
    game.nextRound();
    expect(game.ghosts.length).toBe(4);
  });
});

describe('ultimate', () => {
  const ULT = packCommand(BTN.ultimate, 0);

  it('needs a full charge, then clears danger and hits what is near', () => {
    const game = at(2);
    const p = game.player;
    const g = game.ghosts[0]!;
    [p.x, p.y] = [g.x + 150, g.y];
    game.bullets.push(shot({ x: 30, y: 30 }, 2, true));
    game.charge = ULTIMATE.charge - 1;
    game.step(ULT);
    expect(game.bullets.length).toBe(1);
    game.charge = ULTIMATE.charge;
    game.step(ULT);
    expect(game.bullets.filter((b) => b.hostile)).toEqual([]);
    expect(g.alive).toBe(false);
    expect(game.charge).toBe(0);
  });

  it('is charged by near misses, stops at full, and carries over', () => {
    const game = new Game(1);
    const p = game.player;
    p.invuln = 0;
    let ready = 0;
    for (let i = 0; i < ULTIMATE.charge + 2; i++) {
      game.bullets.push({ ...shot({ x: p.x - 10, y: p.y + 30 }, 2, true), vx: 6, ticksLeft: 60 });
      for (let t = 0; t < 8; t++) {
        game.step(0);
        ready += game.events.filter((e) => e.type === 'ultimateReady').length;
      }
    }
    expect([game.charge, ready]).toEqual([ULTIMATE.charge, 1]);
    finish(game);
    game.nextRound();
    expect(game.charge).toBe(ULTIMATE.charge);
  });

  it('gains a charge from a ghost you shoot, but not from its own kills', () => {
    const game = at(2);
    const g = game.ghosts[0]!;
    game.bullets.push(shot(g, 99));
    game.step(0);
    expect([g.alive, game.charge]).toEqual([false, 1]);

    const other = at(2);
    const target = other.ghosts[0]!;
    [other.player.x, other.player.y] = [target.x + 100, target.y];
    other.charge = ULTIMATE.charge;
    other.step(ULT);
    expect([target.alive, other.charge]).toEqual([false, 0]);
  });

  it('is copied by the ghost, with a warning first', () => {
    const game = new Game(1);
    game.charge = ULTIMATE.charge;
    game.step(ULT);
    finish(game);
    game.nextRound();
    game.step(0);
    expect(game.bombs).toMatchObject([{ kind: 'ultimate', owner: 1 }]);
    let ticks = 0;
    while (!game.events.some((e) => e.type === 'explosion')) {
      game.step(0);
      ticks++;
    }
    expect(ticks).toBeGreaterThanOrEqual(ULTIMATE.ghostFuse - 1);
  });
});
