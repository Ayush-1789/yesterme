import { describe, expect, it } from 'vitest';
import { BULLET, PLAYER, UPGRADE } from '../src/config/balance';
import { UPGRADES, type UpgradeId } from '../src/config/upgrades';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';

const start = (upgrades: UpgradeId[], seed = 5): Game => {
  const game = new Game(seed);
  game.player.upgrades.push(...upgrades);
  (game as unknown as { beginRound(): void }).beginRound();
  game.cores = [];
  return game;
};

const finish = (game: Game, cmd = 0) => {
  game.player.hearts = 99;
  while (game.status === 'playing') game.step(cmd);
};

/** Round 2, against a ghost that had these upgrades and repeated this command. */
const versus = (upgrades: UpgradeId[], cmd: number): Game => {
  const game = start(upgrades);
  finish(game, cmd);
  game.player.upgrades = [];
  game.nextRound(game.offers[0] ?? null);
  game.player.upgrades = [];
  game.cores = [];
  return game;
};

const core = (x: number, y: number) => ({ x, y, hp: 99, bornTick: 0, bladeReady: 0 });

describe('newer upgrades', () => {
  it('long shot reaches 60% farther, for you and your ghost', () => {
    const reach = (game: Game, cmd: number, hostile: boolean) => {
      game.player.hearts = 99;
      game.step(cmd);
      const b = game.bullets.find((o) => o.hostile === hostile)!;
      return b.ticksLeft * Math.abs(b.vx);
    };
    const fire = packCommand(BTN.fire, 0);
    const plain = reach(start([]), fire, false);
    expect(reach(start(['longshot']), fire, false) / plain).toBeCloseTo(1.6, 1);
    const ghostPlain = reach(versus([], fire), 0, true);
    expect(reach(versus(['longshot'], fire), 0, true) / ghostPlain).toBeCloseTo(1.6, 1);
    expect(plain).toBeGreaterThan(BULLET.range * 0.9);
  });

  it('rapid fire shoots a third faster', () => {
    const shots = (...ids: UpgradeId[]) => {
      const game = start(ids);
      let n = 0;
      for (let i = 0; i < 240; i++) {
        game.step(packCommand(BTN.fire, 0));
        n += game.events.filter((e) => e.type === 'shot').length;
      }
      return n;
    };
    expect(shots('rapid') / shots()).toBeCloseTo(4 / 3, 1);
  });

  it('tail gun fires behind you, also with split shot', () => {
    const aims = (...ids: UpgradeId[]) => {
      const game = start(ids);
      game.step(packCommand(BTN.fire, 100));
      return game.bullets.map((b) => b.aim);
    };
    expect(aims('tail')).toEqual([100, 612]);
    expect(aims('split', 'tail')).toHaveLength(4);
  });

  it('seeker hits a target that a straight shot misses, but never turns around', () => {
    const hits = (upgrades: UpgradeId[], dx: number, dy: number) => {
      const game = start(upgrades);
      const { x, y } = game.player;
      game.cores = [core(x + dx, y + dy)];
      game.step(packCommand(BTN.fire, 0));
      for (let i = 0; i < 60; i++) game.step(0);
      return game.cores[0]!.hp < 99;
    };
    expect(hits([], 220, 80)).toBe(false);
    expect(hits(['seeker'], 220, 80)).toBe(true);
    expect(hits(['seeker'], -80, 30)).toBe(false);
  });

  it('a ghost’s seeker shots only bend, so stepping aside still works', () => {
    const game = versus(['seeker'], packCommand(BTN.fire, 0));
    game.player.y = 60;
    game.step(0);
    const b = game.bullets.find((o) => o.hostile)!;
    const before = b.aim;
    game.step(0);
    const turned = Math.abs(((b.aim - before + 512) & 1023) - 512);
    expect(turned).toBeLessThanOrEqual(UPGRADE.seeker.ghostTurn);
  });

  it('shield blocks one hit a round and comes back the next', () => {
    const game = start(['shield']);
    const touchGhost = () => {
      game.player.invuln = 0;
      game.bullets.push({
        x: game.player.x, y: game.player.y, vx: 0, vy: 0, aim: 0, ticksLeft: 5, hostile: true, owner: 1,
        damage: 2, bounces: 0, pierced: null, seeks: false, nearMiss: 'none',
      });
      game.step(0);
    };
    touchGhost();
    expect(game.player.hearts).toBe(PLAYER.hearts);
    expect(game.player.guard).toBe(false);
    expect(game.lastHurt).toBeNull();
    touchGhost();
    expect(game.player.hearts).toBe(PLAYER.hearts - 1);
    finish(game);
    game.nextRound(game.offers[0] ?? null);
    expect(game.player.guard).toBe(true);
  });

  it('a ghost’s shield soaks up one hit, however big', () => {
    const game = versus(['shield'], 0);
    const g = game.ghosts[0]!;
    const hit = () => {
      game.bullets.push({
        x: g.x, y: g.y, vx: 0, vy: 0, aim: 0, ticksLeft: 5, hostile: false, owner: 0,
        damage: 99, bounces: 0, pierced: null, seeks: false, nearMiss: 'none',
      });
      game.step(0);
    };
    hit();
    expect([g.alive, g.hp]).toEqual([true, g.maxHp]);
    hit();
    expect(g.alive).toBe(false);
  });
});

describe('the same seed', () => {
  it('offers the same upgrades, however differently the round went', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const offers = [0, packCommand(BTN.fire | BTN.right | BTN.dash, 300)].map((cmd) => {
        const game = new Game(seed);
        game.player.hearts = 99;
        while (game.status === 'playing') {
          game.progress = 99;
          game.step(cmd);
        }
        return game.offers;
      });
      expect(offers[0]).toHaveLength(UPGRADE.offers);
      expect(offers[1]).toEqual(offers[0]);
    }
  });

  it('reaches every upgrade across seeds, evenly', () => {
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 400; seed++) {
      const game = new Game(seed);
      game.progress = 99;
      game.player.hearts = 99;
      while (game.status === 'playing') game.step(0);
      for (const id of game.offers) seen.set(id, (seen.get(id) ?? 0) + 1);
    }
    expect(seen.size).toBe(UPGRADES.length);
    const expected = (400 * UPGRADE.offers) / UPGRADES.length;
    for (const [id, n] of seen) expect(Math.abs(n - expected), id).toBeLessThan(expected * 0.45);
  });
});
