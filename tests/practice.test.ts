import { describe, expect, it } from 'vitest';
import { PLAYER, ULTIMATE } from '../src/config/balance';
import { BTN, packCommand } from '../src/sim/command';
import { LESSONS, PRACTICE, Practice, type Lesson } from '../src/sim/practice';
import { botCommand } from './bot';

/** Runs until the lesson ends, or fails after a minute of game time. */
const during = (p: Practice, lesson: Lesson, act: () => number) => {
  expect(p.lesson).toBe(lesson);
  for (let i = 0; p.lesson === lesson; i++) {
    if (i > 3600) throw new Error(`stuck in ${lesson}`);
    p.step(act());
  }
};

const upTo = (lesson: Lesson, seed = 1): Practice => {
  const p = new Practice(seed);
  const acts: Partial<Record<Lesson, () => number>> = {
    move: () => packCommand(BTN.right, 0),
    dash: () => {
      const wall = p.bullets.find((b) => b.hostile);
      const close = wall && Math.abs(wall.x - p.player.x) < 120;
      const towards = wall && wall.vx > 0 ? BTN.left : BTN.right;
      return packCommand(close ? BTN.dash | towards : 0, 0);
    },
    ultimate: () => packCommand(BTN.ultimate, 0),
  };
  for (const l of LESSONS) {
    if (l === lesson) break;
    during(p, l, acts[l] ?? (() => botCommand(p)));
  }
  return p;
};

describe('tutorial', () => {
  it('can be finished, in order, from many seeds', () => {
    for (let seed = 1; seed <= 12; seed++) expect(upTo('done', seed).lesson).toBe('done');
  });

  it('waits forever for a player who does nothing, and never kills them', () => {
    for (const lesson of ['move', 'shoot', 'dash', 'ghost', 'ultimate'] as const) {
      const p = upTo(lesson);
      for (let i = 0; i < 3000; i++) p.step(0);
      expect([p.lesson, p.status, p.player.hearts]).toEqual([lesson, 'playing', PLAYER.hearts]);
    }
  });

  it('cannot pass the bullet wall without dashing', () => {
    const p = upTo('dash');
    for (let i = 0; i < 1500; i++) {
      const button = [BTN.up, BTN.left, BTN.down, BTN.right][Math.floor(i / 60) % 4]!;
      p.step(packCommand(button, 0));
    }
    expect(p.lesson).toBe('dash');
    expect(p.wallHits).toBeGreaterThan(2);
  });

  it('turns your recording into a ghost that loops it exactly', () => {
    const p = upTo('record');
    const path: number[][] = [];
    during(p, 'record', () => {
      if (p.tick > 0) path.push([p.player.x, p.player.y]);
      return botCommand(p);
    });
    const ghost = p.ghosts[0]!;
    for (let loop = 0; loop < 2; loop++) {
      for (let i = 0; i < PRACTICE.recordTicks - 1; i++) {
        p.step(0);
        expect([ghost.x, ghost.y]).toEqual(path[i]);
      }
      p.step(0);
    }
  });

  it('hands over a full ultimate', () => {
    expect(upTo('ultimate').charge).toBe(ULTIMATE.charge);
  });
});

describe('end screen facts', () => {
  it('knows what hurt you', async () => {
    const { Game } = await import('../src/sim/game');
    const game = new Game(1);
    while (game.status === 'playing') game.step(packCommand(BTN.fire, 0));
    expect(game.lastHurt).toEqual({ how: 'time', owner: 0 });
    game.nextRound();
    game.player.hearts = 99;
    const g = game.ghosts[0]!;
    for (let i = 0; i < 70; i++) game.step(0);
    [game.player.x, game.player.y] = [g.x + 60, g.y];
    for (let i = 0; i < 30; i++) game.step(0);
    expect(game.lastHurt).toEqual({ how: 'bullet', owner: 1 });
    for (let i = 0; i < 80; i++) game.step(0);
    [game.player.x, game.player.y, game.player.invuln] = [g.x - 10, g.y, 0];
    game.step(0);
    expect(game.lastHurt).toEqual({ how: 'touch', owner: 1 });
  });

  it('adds up: round scores make the total', async () => {
    const { playBot } = await import('./bot');
    const { game } = playBot(2, 6, false);
    const sum = game.stats.roundScores.reduce((a, b) => a + (b ?? 0), 0);
    expect(sum).toBe(game.score);
    expect(game.stats.bosses).toBe(1);
    expect(game.stats.cores).toBeGreaterThan(100);
  });
});

describe('meeting your ghost', () => {
  it('starts you well away from it, for every seed', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const p = upTo('ghost', seed);
      const g = p.ghosts[0]!;
      expect(Math.hypot(g.x - p.player.x, g.y - p.player.y)).toBeGreaterThan(400);
    }
  });
});
