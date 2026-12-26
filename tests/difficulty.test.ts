import { describe, expect, it } from 'vitest';
import { BOSS, BULLET, ROUND, isBossRound, quotaFor } from '../src/config/balance';
import { DIFFICULTIES, DIFFICULTY_IDS, quotaOn } from '../src/config/difficulty';
import { hashGame, replayRun } from '../src/replay/runLog';
import { ghostColor } from '../src/render/renderer';
import { Game } from '../src/sim/game';
import { playBot } from './bot';

const { easy, medium, hard } = DIFFICULTIES;

describe('difficulties', () => {
  it('medium is the game in balance.ts', () => {
    for (let round = 1; round <= 20; round++) {
      expect(quotaOn(medium, round)).toBe(isBossRound(round) ? 0 : quotaFor(round) - ROUND.quotaCut + ROUND.classicExtra);
    }
    expect(new Game(1).difficulty).toBe(medium);
  });

  it('ask for fewer or more cores', () => {
    expect([1, 2, 5, 9].map((r) => quotaOn(easy, r))).toEqual([11, 15, 0, 33]);
    expect([1, 2, 5, 9].map((r) => quotaOn(hard, r))).toEqual([16, 22, 0, 47]);
  });

  it('replay exactly, with their own bullets, bosses, ghosts and scores', { timeout: 40000 }, () => {
    for (const id of DIFFICULTY_IDS) {
      const d = DIFFICULTIES[id];
      const { game, log } = playBot(3, 11, false, id);
      let shots = 0;
      let bossTicks = 0;
      let mostGhosts = 0;
      const again = replayRun(JSON.parse(JSON.stringify(log)), (g) => {
        for (const b of g.bullets) {
          if (!b.hostile) continue;
          shots++;
          expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BULLET.speed * d.bulletSpeedScale);
        }
        if (g.round === 5) bossTicks = g.roundTicks;
        mostGhosts = Math.max(mostGhosts, g.tracks.length);
      });
      expect(hashGame(again)).toBe(hashGame(game));
      expect(Number.isInteger(game.score)).toBe(true);
      expect(shots).toBeGreaterThan(0);
      expect(bossTicks).toBe(BOSS.roundTicks(4) + d.bossExtraTicks);
      // Eight rounds leave a ghost by round 9, and the first boss took one of them.
      expect(mostGhosts).toBe(Math.min(d.maxGhosts, 7));
    }
    expect(hard.maxGhosts).toBe(ROUND.maxGhosts);
  });
});

describe('ghost colours', () => {
  it('differ for every ghost up to the final boss', () => {
    const rounds = [1, 2, 3, 4, 6, 7, 8, 9];
    expect(new Set(rounds.map(ghostColor)).size).toBe(rounds.length);
  });
});
