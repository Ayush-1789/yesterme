import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARENA, BULLET, GHOST, PLAYER, ROUND, SCORE, UPGRADE } from '../src/config/balance';
import { createRunLog, hashGame, replayRun } from '../src/replay/runLog';
import { BTN, commandAim, packCommand } from '../src/sim/command';
import { Game, type Bullet } from '../src/sim/game';
import { UPGRADES, type UpgradeId } from '../src/config/upgrades';
import { aimAlong, cosAim, dist2, sinAim, turnAim } from '../src/sim/math';
import { playBot } from './bot';

const finishRound = (game: Game, cmd: number) => {
  while (game.status === 'playing') game.step(cmd);
};

const advance = (game: Game) =>
  game.nextRound(game.offers[0] ?? null, game.mustErase ? game.tracks[0]!.round : null);

/** A motionless bullet, unless told otherwise. */
const bullet = (over: Partial<Bullet>): Bullet => ({
  x: 0, y: 0, vx: 0, vy: 0, aim: 0, ticksLeft: 5, hostile: false, owner: 0,
  damage: BULLET.damage, bounces: 0, pierced: null, seeks: false, nearMiss: 'none', ...over,
});

/** Round 2 against a ghost that had these upgrades and repeated this command. */
const versusGhost = (upgrades: UpgradeId[], cmd: number): Game => {
  const game = new Game(5);
  game.player.upgrades.push(...upgrades);
  (game as unknown as { beginRound(): void }).beginRound();
  game.player.hearts = 99;
  finishRound(game, cmd);
  game.player.upgrades = [];
  advance(game);
  game.player.upgrades = [];
  return game;
};

describe('replays', () => {
  it('notice a changed input on the very tick it happens', () => {
    const { log, hashes } = playBot(3);
    log.rounds[0]!.commands[300]! ^= BTN.up;
    const replayed: number[] = [];
    try {
      replayRun(log, (g) => replayed.push(hashGame(g)));
    } catch {
      // The altered run may end early, which makes the rest of the log illegal.
    }
    expect(replayed.slice(0, 300)).toEqual(hashes.slice(0, 300));
    expect(replayed[300]).not.toBe(hashes[300]);
  });

  it('reject logs from other rules', () => {
    expect(() => replayRun({ ...createRunLog(1), rules: -1 })).toThrow();
  });
});

describe('ghosts', () => {
  it('follow the recorded round exactly, shots included', () => {
    const game = new Game(7);
    const path: [number, number, number][] = [];
    let shots = 0;
    for (let t = 0; t < ROUND.ticks; t++) {
      const move = [BTN.right, BTN.down, BTN.left, BTN.up][Math.floor(t / 40) % 4]!;
      game.step(packCommand(move | BTN.fire | (t % 150 === 0 ? BTN.dash : 0), t));
      path.push([game.player.x, game.player.y, game.player.aim]);
      shots += game.events.filter((e) => e.type === 'shot').length;
    }
    game.player.hearts = 99;
    advance(game);
    let ghostShots = 0;
    for (const expected of path) {
      game.step(packCommand(0, 0));
      const g = game.ghosts[0]!;
      expect([g.x, g.y, g.aim]).toEqual(expected);
      ghostShots += game.events.filter((e) => e.type === 'shot' && e.hostile).length;
    }
    expect(ghostShots).toBe(shots);
    expect(shots).toBeGreaterThan(100);
  });

  it('are added one per round, even after a missed quota, and revive', () => {
    const game = new Game(1);
    game.player.hearts = 99;
    for (let round = 1; round <= 4; round++) {
      expect(game.ghosts.length).toBe(round - 1);
      expect(game.ghosts.every((g) => g.alive)).toBe(true);
      game.ghosts.forEach((g) => (g.alive = false));
      finishRound(game, 0);
      if (round < 4) advance(game);
    }
    expect(game.tracks.map((t) => t.round)).toEqual([1, 2, 3, 4]);
  });

  it('start far from the player and shoot at 60% speed', () => {
    const game = new Game(5);
    game.player.hearts = 99;
    while (game.status === 'playing') game.step(packCommand(BTN.fire, 0));
    advance(game);
    const g = game.ghosts[0]!;
    expect(dist2(g.x, g.y, game.player.x, game.player.y)).toBeGreaterThan(300 ** 2);
    game.step(packCommand(0, 0));
    const b = game.bullets.find((x) => x.hostile)!;
    expect(b.vx).toBeCloseTo(BULLET.speed * GHOST.bulletSpeedScale);
  });
});

describe('rules', () => {
  it('takes a heart for a missed quota and ends the run at zero', () => {
    const game = new Game(1);
    game.player.hearts = 1;
    finishRound(game, 0);
    expect(game.status).toBe('dead');
  });

  it('keeps the quota when it is met', () => {
    const game = new Game(1);
    game.progress = game.quota;
    finishRound(game, 0);
    expect(game.player.hearts).toBe(PLAYER.hearts);
  });

  it('a hostile bullet hurts once, then invincibility holds; dashing avoids it', () => {
    const hit = (dash: boolean) => {
      const game = new Game(1);
      const p = game.player;
      p.invuln = 0;
      for (let i = 0; i < 3; i++) {
        game.bullets.push(bullet({ x: p.x, y: p.y, hostile: true }));
      }
      game.step(packCommand(dash ? BTN.dash : 0, 0));
      return p.hearts;
    };
    expect(hit(false)).toBe(PLAYER.hearts - 1);
    expect(hit(true)).toBe(PLAYER.hearts);
  });

  it('counts a killed ghost as 3 cores, once, even when that jumps past the quota', () => {
    const game = new Game(1);
    game.player.hearts = 99;
    finishRound(game, 0);
    advance(game);
    game.progress = game.quota - 1;
    const g = game.ghosts[0]!;
    const hitGhost = () => {
      game.bullets.push(bullet({ x: g.x, y: g.y }));
      game.step(0);
      return game.events.map((e) => e.type);
    };
    for (let i = 1; i < GHOST.hp / BULLET.damage; i++) expect(hitGhost()).toEqual(['ghostHit']);
    expect(hitGhost()).toEqual(['ghostKilled', 'quotaMet']);
    expect(g.alive).toBe(false);
    expect(game.progress).toBe(game.quota - 1 + GHOST.coreValue);
    expect(hitGhost()).toEqual([]);
  });

  it('keeps the player in the arena', () => {
    const game = new Game(1);
    for (let i = 0; i < 400; i++) game.step(packCommand(BTN.right | BTN.down, 0));
    expect(game.player.x).toBe(ARENA.w - PLAYER.radius);
    expect(game.player.y).toBe(ARENA.h - PLAYER.radius);
  });
});

describe('score and choices', () => {
  const endWith = (progress: number) => {
    const game = new Game(4);
    game.progress = progress;
    finishRound(game, 0);
    return game;
  };

  it('offers 3 different upgrades for a met quota, and none for a missed one', () => {
    const met = endWith(99);
    expect(new Set(met.offers).size).toBe(UPGRADE.offers);
    expect(() => met.nextRound(null)).toThrow();
    const notOffered = UPGRADES.find((u) => !met.offers.includes(u.id))!.id;
    expect(() => met.nextRound(notOffered)).toThrow();
    const taken = met.offers[0]!;
    met.nextRound(taken);
    expect(met.player.upgrades).toEqual([taken]);
    met.progress = 99;
    finishRound(met, 0);
    expect(met.offers).not.toContain(taken);

    const missed = endWith(0);
    expect(missed.offers).toEqual([]);
    missed.nextRound(null);
    expect(missed.round).toBe(2);
  });

  it('never offers glass cannon on the last heart', () => {
    for (let seed = 0; seed < 60; seed++) {
      const game = new Game(seed);
      game.player.hearts = 1;
      game.tick = ROUND.ticks - 1;
      game.progress = 99;
      game.step(0);
      expect(game.offers.length).toBe(UPGRADE.offers);
      expect(game.offers).not.toContain('glass');
    }
  });

  it('banking keeps everything and dying keeps a quarter', () => {
    const banked = endWith(99);
    banked.score = 1000;
    banked.bank();
    expect([banked.status, banked.finalScore]).toEqual(['banked', 1000]);
    expect(() => banked.nextRound(null)).toThrow();

    const dead = new Game(1);
    dead.player.hearts = 1;
    dead.score = 1010;
    finishRound(dead, 0);
    expect([dead.status, dead.finalScore]).toEqual(['dead', 252]);
  });

  it('multiplies points by round', () => {
    const game = versusGhost([], 0);
    game.score = 0;
    const c = game.cores[0]!;
    game.bullets.push(bullet({ x: c.x, y: c.y, damage: 99 }));
    game.step(0);
    expect(game.score).toBe(SCORE.core * 1.5);
  });

  it('scores a near miss once, only if the bullet approached and you were vulnerable', () => {
    const pass = (offsetX: number, invuln: number) => {
      const game = new Game(1);
      const p = game.player;
      p.invuln = invuln;
      game.bullets.push(
        bullet({ x: p.x + offsetX, y: p.y + 30, vx: 6, ticksLeft: 60, hostile: true }),
      );
      let count = 0;
      for (let i = 0; i < 50; i++) {
        game.step(0);
        count += game.events.filter((e) => e.type === 'nearMiss').length;
      }
      expect(p.hearts).toBe(PLAYER.hearts);
      return [count, game.score];
    };
    expect(pass(-100, 0)).toEqual([1, SCORE.nearMiss]);
    expect(pass(5, 0)).toEqual([0, 0]); // already leaving
    expect(pass(-100, 60)).toEqual([0, 0]);
  });
});

describe('upgrades', () => {
  const withUpgrade = (...ids: UpgradeId[]) => {
    const game = new Game(5);
    game.player.upgrades.push(...ids);
    game.cores = [];
    return game;
  };
  const core = (x: number, y: number) => ({ x, y, hp: 4, bornTick: 0, bladeReady: 0 });

  it('split fires three half-strength bullets; glass doubles damage', () => {
    const shots = (...ids: UpgradeId[]) => {
      const game = withUpgrade(...ids);
      game.step(packCommand(BTN.fire, 0));
      return game.bullets.map((b) => b.damage);
    };
    expect(shots()).toEqual([2]);
    expect(shots('split')).toEqual([1, 1, 1]);
    expect(shots('glass')).toEqual([4]);
    expect(shots('split', 'glass')).toEqual([2, 2, 2]);
  });

  it('glass costs a heart when picked', () => {
    const game = new Game(1);
    game.progress = 99;
    finishRound(game, 0);
    game.offers = ['glass'];
    game.nextRound('glass');
    expect(game.player.hearts).toBe(PLAYER.hearts - 1);
  });

  it('ricochet bounces exactly once, back the way it came', () => {
    const game = withUpgrade('ricochet');
    game.player.x = ARENA.w - 100;
    game.step(packCommand(BTN.fire, 0));
    let bounces = 0;
    let after = 0;
    for (let i = 0; i < 120; i++) {
      game.step(packCommand(0, 0));
      if (game.events.some((e) => e.type === 'bounce')) {
        bounces++;
        after = game.bullets[0]!.vx;
        expect(game.bullets[0]!.aim).toBe(512);
      }
    }
    expect(bounces).toBe(1);
    expect(after).toBeLessThan(0);
    expect(game.bullets).toEqual([]);
  });

  it('piercer hits each target in line once', () => {
    const game = withUpgrade('piercer');
    const { x, y } = game.player;
    game.cores = [core(x + 100, y), core(x + 200, y)];
    const [a, b] = game.cores;
    game.step(packCommand(BTN.fire, 0));
    for (let i = 0; i < 40; i++) game.step(0);
    expect([a!.hp, b!.hp]).toEqual([2, 2]);
  });

  it('blast dash smashes cores where the dash ends', () => {
    const game = withUpgrade('blast');
    const { x, y } = game.player;
    game.cores = [core(x + 158, y + 60)];
    game.step(packCommand(BTN.dash | BTN.right, 0));
    expect(game.progress).toBe(0);
    for (let i = 0; i < PLAYER.dashTicks; i++) game.step(0);
    expect(game.progress).toBe(1);
  });

  it('mines wait, then blow up under a target', () => {
    const game = withUpgrade('mines');
    const { x, y } = game.player;
    game.step(packCommand(BTN.dash | BTN.right, 0));
    for (let i = 0; i < 40; i++) game.step(0);
    expect(game.bombs.length).toBe(1);
    game.cores = [core(x, y)];
    game.step(0);
    expect(game.bombs.length).toBe(0);
    expect(game.progress).toBe(1);
  });

  it('orbital cuts on a timer, not every tick', () => {
    const game = withUpgrade('orbital');
    const c = core(game.player.x + UPGRADE.orbital.distance, game.player.y);
    game.cores = [c];
    game.step(0);
    game.step(0);
    expect(c.hp).toBe(2);
  });

  it('bullet time slows ghosts without losing or repeating any of their shots', () => {
    const count = (slow: boolean) => {
      const game = versusGhost([], packCommand(BTN.fire, 256));
      let shots = 0;
      let target = 400;
      for (let i = 0; i < 1200 && game.ghostTime < target; i++) {
        if (slow && i % 90 === 0) game.slowTicks = 54;
        game.step(0);
        shots += game.events.filter((e) => e.type === 'shot').length;
      }
      return { shots, tick: game.tick };
    };
    const normal = count(false);
    const slowed = count(true);
    expect(slowed.shots).toBe(normal.shots);
    expect(slowed.tick).toBeGreaterThan(normal.tick * 1.4);
  });

  it('a near miss triggers bullet time, and only with the upgrade', () => {
    const rateAfter = (...ids: UpgradeId[]) => {
      const game = withUpgrade(...ids);
      const p = game.player;
      p.invuln = 0;
      game.bullets.push(bullet({ x: p.x - 10, y: p.y + 30, vx: 6, ticksLeft: 60, hostile: true }));
      for (let i = 0; i < 6; i++) game.step(0);
      return game.rate;
    };
    expect(rateAfter()).toBe(1);
    expect(rateAfter('bulletTime')).toBe(UPGRADE.bulletTime.rate);
  });

  it('ghosts use the upgrades from their own round against you', () => {
    const split = versusGhost(['split'], packCommand(BTN.fire, 0));
    split.step(0);
    expect(split.bullets.filter((b) => b.hostile).length).toBe(3);

    // Stand on a ghost's blast or mine: both warn first, then hurt.
    for (const id of ['blast', 'mines'] as const) {
      const game = versusGhost([id], packCommand(BTN.dash | BTN.right, 0));
      const p = game.player;
      let warnedAt = -1;
      for (let i = 0; i < 200; i++) {
        game.step(0);
        const bomb = game.bombs[0];
        if (bomb) [p.x, p.y] = [bomb.x, bomb.y];
        if (bomb?.fuse != null && warnedAt < 0) warnedAt = i;
        const boom = game.events.find((e) => e.type === 'explosion');
        if (boom) {
          expect(boom).toMatchObject({ hostile: true });
          expect(i - warnedAt).toBeGreaterThanOrEqual(20);
          break;
        }
        expect(i).toBeLessThan(199);
      }
    }
  });

  it('killing a ghost clears its mines but not yours', () => {
    const game = versusGhost(['mines'], packCommand(BTN.dash, 0));
    game.step(0);
    game.bombs.push({ kind: 'mine', x: 5, y: 5, owner: 0, age: 0, fuse: null });
    expect(game.bombs.length).toBe(2);
    const g = game.ghosts[0]!;
    while (g.dashing) game.step(0);
    game.bullets.push(bullet({ x: g.x, y: g.y, damage: 99 }));
    game.step(0);
    expect(g.alive).toBe(false);
    expect(game.bombs.map((b) => b.owner)).toEqual([0]);
  });
});

describe('determinism', () => {
  it('aims within one step of the true angle, and turns the short way', () => {
    for (let i = 0; i < 720; i++) {
      const a = (i / 720) * Math.PI * 2;
      const exact = (a / (Math.PI * 2)) * 1024;
      const off = Math.abs(aimAlong(Math.cos(a) * 300, Math.sin(a) * 300) - exact);
      expect(Math.min(off, 1024 - off)).toBeLessThanOrEqual(1);
    }
    expect([aimAlong(1, 0), aimAlong(0, 1), aimAlong(0, -1)]).toEqual([0, 256, 768]);
    expect(turnAim(1020, 10, 5)).toBe(1);
    expect(turnAim(10, 1020, 5)).toBe(5);
    expect(turnAim(100, 103, 12)).toBe(103);
  });

  it('has an accurate aim table and lossless commands', () => {
    for (let i = 0; i < 1024; i++) {
      expect(sinAim(i)).toBeCloseTo(Math.sin((i / 1024) * Math.PI * 2), 12);
      expect(cosAim(i)).toBeCloseTo(Math.cos((i / 1024) * Math.PI * 2), 12);
      expect(commandAim(packCommand(63, i))).toBe(i);
    }
  });

  it('uses nothing in the sim that can differ between browsers or runs', () => {
    const banned =
      /Math\.(random|sin|cos|tan|asin|acos|atan2?|hypot|pow|exp|log\w*|cbrt|sqrt)\s*\(|\w \*\* |Date\b|performance/;
    for (const dir of ['src/sim', 'src/replay', 'src/config']) {
      for (const file of readdirSync(dir)) {
        expect(readFileSync(`${dir}/${file}`, 'utf8'), file).not.toMatch(banned);
      }
    }
  });
});
