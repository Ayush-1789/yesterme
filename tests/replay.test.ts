import { describe, expect, it } from 'vitest';
import { UPGRADES, type UpgradeId } from '../src/config/upgrades';
import { hashGame, replayRun } from '../src/replay/runLog';
import { TRACK_ULTIMATE } from '../src/replay/track';
import { playBot } from './bot';

describe('whole runs', () => {
  it('replay bit for bit through bosses, erased ghosts, and ultimates, in every mode', { timeout: 40000 }, () => {
    const ghosted = new Set<UpgradeId>();
    let furthest = 0;
    let bosses = 0;
    let ultimateGhosts = 0;
    let deaths = 0;
    for (const [seed, bankAfter, mode] of [
      [1, 10, 'classic'], [2, 10, 'classic'], [3, 10, 'classic'], [5, 6, 'classic'], [6, 10, 'classic'],
      [14, 10, 'classic'], [17, 10, 'classic'], [1, 10, 'twist'], [2, 10, 'twist'], [5, 10, 'twist'],
      [1, 16, 'endless'], [4, 16, 'endless'],
    ] as const) {
      const { log, hashes, game } = playBot(seed, bankAfter, true, 'medium', mode);
      const replayed: number[] = [];
      const again = replayRun(JSON.parse(JSON.stringify(log)), (g) => replayed.push(hashGame(g)));
      // Compared as text: a mismatch in a long run would otherwise print for minutes.
      expect(replayed.join() === hashes.join(), `${mode} ${seed}`).toBe(true);
      expect(hashGame(again)).toBe(hashGame(game));
      expect(again.finalScore).toBe(game.finalScore);

      furthest = Math.max(furthest, game.round);
      bosses += log.rounds.filter((r) => r.erase !== null).length;
      if (game.status === 'dead') deaths++;
      for (const t of game.tracks) {
        t.upgrades.forEach((u) => ghosted.add(u));
        if (t.flags.some((f) => f & TRACK_ULTIMATE)) ultimateGhosts++;
      }
    }
    // Otherwise this test covers less than it claims.
    expect(furthest).toBeGreaterThan(10);
    expect(bosses).toBeGreaterThan(5);
    expect(ultimateGhosts).toBeGreaterThan(0);
    expect(ghosted.size).toBe(UPGRADES.length);
    console.info(`${deaths} of 12 runs ended in death`);
  });
});
