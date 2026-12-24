import { describe, expect, it } from 'vitest';
import { UPGRADES, type UpgradeId } from '../src/config/upgrades';
import { hashGame, replayRun } from '../src/replay/runLog';
import { TRACK_ULTIMATE } from '../src/replay/track';
import { playBot } from './bot';

describe('whole runs', () => {
  it('replay bit for bit through bosses, erased ghosts, ultimates and endless', { timeout: 40000 }, () => {
    const ghosted = new Set<UpgradeId>();
    let furthest = 0;
    let bosses = 0;
    let ultimateGhosts = 0;
    let deaths = 0;
    for (const [seed, bankAfter] of [[1, 16], [2, 11], [3, 11], [4, 11], [5, 6], [6, 11], [14, 16], [17, 16]] as const) {
      const { log, hashes, game } = playBot(seed, bankAfter);
      const replayed: number[] = [];
      const again = replayRun(JSON.parse(JSON.stringify(log)), (g) => replayed.push(hashGame(g)));
      // Compared as text: a mismatch in a long run would otherwise print for minutes.
      expect(replayed.join() === hashes.join(), `seed ${seed}`).toBe(true);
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
    console.info(`${deaths} of 8 runs ended in death`);
  });
});
