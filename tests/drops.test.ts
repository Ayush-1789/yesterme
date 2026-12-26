import { describe, expect, it } from 'vitest';
import { DROP, type DropId } from '../src/config/drops';
import { replayRun, hashGame } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { addEnemy } from '../src/sim/enemies';
import { Game } from '../src/sim/game';
import { Practice } from '../src/sim/practice';
import { playBot } from './bot';
import { bullet } from './bullet';

function having(kind: DropId | null): Game {
  const g = new Game(5, 'medium');
  Object.assign(g, { cores: [], ghosts: [] });
  Object.assign(g.player, { x: 640, y: 360, invuln: 0 });
  if (kind) g.drops.lying = { kind, x: 640, y: 360, left: DROP.life };
  g.step(0);
  g.player.invuln = 0;
  return g;
}

/** The spot and the time of the first one. */
function first(g: Game): { x: number; y: number; at: number } {
  while (!g.drops.lying && g.status === 'playing') {
    g.player.hearts = 3;
    g.step(0);
  }
  return { x: g.drops.lying!.x, y: g.drops.lying!.y, at: g.tick };
}

describe('power drops', () => {
  it('land in time, the same for everyone with the same seed, and not beside you', () => {
    const spots = [1, 2, 3].map((seed) => first(new Game(seed, 'medium')));
    expect(spots).toEqual([1, 2, 3].map((seed) => first(new Game(seed, 'medium'))));
    for (const s of spots) {
      expect(s.at).toBeGreaterThanOrEqual(DROP.first[0]);
      expect(s.at).toBeLessThanOrEqual(DROP.first[1] + 60);
      expect(Math.hypot(s.x - 640, s.y - 360)).toBeGreaterThan(200);
    }
  });

  it('last eight seconds and are gone if you leave them', () => {
    const g = having('flame');
    expect(g.drops.has('flame')).toBe(true);
    for (let i = 0; i < DROP.lasts; i++) g.step(0);
    expect(g.drops.power).toBeNull();
    expect(DROP.lasts).toBe(480);
    const left = having(null);
    left.drops.lying = { kind: 'giant', x: 100, y: 100, left: 3 };
    for (let i = 0; i < 4; i++) left.step(0);
    expect([left.drops.lying, left.drops.power]).toEqual([null, null]);
  });

  it('Giant cannot be hurt and crushes what it touches', () => {
    const g = having('giant');
    const e = addEnemy(g, 'chaser', 670, 360);
    g.bullets = [bullet({ x: 600, y: 360, vx: 5, ticksLeft: 30 })];
    for (let i = 0; i < 60; i++) g.step(0);
    expect([e.alive, g.player.hearts]).toEqual([false, 3]);
  });

  it('Flamethrower burns in front of you while you shoot, not behind', () => {
    const g = having('flame');
    const [front, back] = [addEnemy(g, 'splitter', 790, 360), addEnemy(g, 'splitter', 490, 360)];
    for (let i = 0; i < 8; i++) {
      g.bullets = [];
      g.step(packCommand(BTN.fire, 0));
    }
    expect([front.hp < front.maxHp, back.hp < back.maxHp]).toEqual([true, false]);
  });

  it('Overdrive is three times as fast, and bullets pass you by', () => {
    const flown = (kind: DropId | null) => {
      const g = having(kind);
      for (let i = 0; i < 20; i++) g.step(BTN.right);
      return g.player.x - 640;
    };
    expect(flown('speed') / flown(null)).toBeCloseTo(3, 1);
    const g = having('speed');
    g.bullets = [bullet({ x: 620, y: 360, vx: 4, ticksLeft: 30 })];
    for (let i = 0; i < 20; i++) g.step(0);
    expect(g.player.hearts).toBe(3);
  });

  it('stay out of the tutorial', () => {
    const g = new Practice(1);
    for (let i = 0; i < 2000 && g.status === 'playing'; i++) {
      g.step(0);
      expect(g.drops.lying).toBeNull();
    }
  });

  it('come out the same in a replay, in Boss Rush too', () => {
    for (const mode of ['classic', 'rush'] as const) {
      const { game, log } = playBot(4, 3, false, 'medium', mode);
      expect(hashGame(replayRun(log)), mode).toBe(hashGame(game));
    }
  });
});
