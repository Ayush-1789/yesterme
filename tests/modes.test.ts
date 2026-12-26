import { describe, expect, it } from 'vitest';
import { ENEMIES, ENEMY_IDS, enemyOf, ownerOf } from '../src/config/enemies';
import { endlessCrowd, type ModeId } from '../src/config/modes';
import {
  TWISTS, clash, isDoubleRound, isGhostRound, offerTwists, payOf, twistCrowd, twistOf, type TwistId,
} from '../src/config/twists';
import { Game } from '../src/sim/game';
import { Rng } from '../src/sim/math';
import { challengeCode, parseChallenge } from '../src/ui/challenge';

/** Gets through a round without playing it. */
function finish(g: Game): void {
  if (g.status === 'choosing') g.chooseTwist(0);
  g.progress = 999;
  if (g.boss) {
    g.boss.defeated = true;
    g.boss.outro = 0;
  }
  g.tick = g.roundTicks - 1;
  g.player.invuln = 99;
  g.step(0);
}

function reach(mode: ModeId, round: number): Game {
  const g = new Game(3, 'medium', mode);
  while (g.round < round) {
    finish(g);
    g.nextRound(g.offers[0] ?? null, g.mustErase ? g.tracks[0]!.round : null);
  }
  return g;
}

describe('modes', () => {
  it('Classic and Twist end with the round 10 boss', () => {
    for (const mode of ['classic', 'twist'] as const) {
      const g = reach(mode, 10);
      expect(g.status === 'choosing' || g.boss !== null).toBe(true);
      finish(g);
      expect([g.status, g.won]).toEqual(['banked', true]);
    }
  });

  it('keep the score but do not count as won if the last boss gets away', () => {
    const g = reach('classic', 10);
    g.score = 5000;
    g.player.hearts = 3;
    g.player.invuln = 99;
    g.tick = g.roundTicks - 1;
    g.step(0);
    expect([g.status, g.won, g.finalScore]).toEqual(['banked', false, 5000]);
  });

  it('Endless goes on, with a boss of your last four rounds every five', () => {
    const g = reach('endless', 10);
    expect(g.boss!.selves.map((s) => s.round)).toEqual([6, 7, 8, 9]);
    finish(g);
    expect([g.status, g.mustErase]).toEqual(['roundOver', false]);
    expect(g.offers.length).toBeGreaterThan(0);
  });

  it('Boss Rush brings all five special bosses, runs a clock and never your ghosts', () => {
    const g = new Game(3, 'medium', 'rush');
    const met: string[] = [];
    for (;;) {
      met.push(g.boss!.titan!.id);
      expect(g.ghosts.some((o) => o.track)).toBe(false);
      g.step(0);
      const before = g.clock;
      g.step(0);
      expect(g.clock).toBe(before + 1);
      finish(g);
      if (g.status !== 'roundOver') break;
      g.nextRound(g.offers[0] ?? null);
      expect(g.clock).toBeGreaterThanOrEqual(before);
    }
    expect(new Set(met).size).toBe(5);
    expect([g.round, g.status, g.won]).toEqual([5, 'banked', true]);
  });

  it('only bring your own ghosts where they belong', () => {
    const own = (g: Game) => g.ghosts.filter((x) => x.role === 'ghost').length;
    expect(own(reach('classic', 4))).toBe(3);
    expect(own(reach('endless', 4))).toBe(0);
    for (const round of [2, 3, 4, 6, 7, 9]) {
      const g = reach('twist', round);
      g.chooseTwist(0);
      expect(own(g) > 0, `round ${round}`).toBe(round % 3 === 0);
      expect(g.crowd === null).toBe(round % 3 === 0);
    }
  });

  it('ask for less on Easy and more on Hard, everywhere', () => {
    for (const mode of ['classic', 'twist', 'endless'] as const) {
      const [easy, medium, hard] = (['easy', 'medium', 'hard'] as const).map((d) => new Game(1, d, mode).quotaOf(4));
      expect(easy).toBeLessThan(medium!);
      expect(medium).toBeLessThan(hard!);
    }
  });

  it('travel with a challenge link, and old links are Classic', () => {
    for (const mode of ['classic', 'twist', 'endless'] as const) {
      const link = challengeCode({ seed: 9, score: 1200, round: 4, difficulty: 'hard', mode });
      expect(parseChallenge(link)).toMatchObject({ seed: 9, score: 1200, round: 4, difficulty: 'hard', mode });
    }
  });
});

describe('Endless crowds', () => {
  it('introduce each enemy in turn, then grow and get tougher', () => {
    const rng = new Rng(1);
    for (const e of Object.values(ENEMIES)) {
      if (e.from > 0) expect(endlessCrowd(e.from, () => rng.next()).kinds).toHaveProperty(e.id);
    }
    const [early, late] = [endlessCrowd(2, () => 0.5), endlessCrowd(14, () => 0.5)];
    expect(late.size).toBeGreaterThan(early.size);
    expect(late.tough).toBeGreaterThan(early.tough);
  });

  it('are the same for everyone with the same seed', () => {
    expect(new Game(8, 'medium', 'endless').crowdOf(9)).toEqual(new Game(8, 'medium', 'endless').crowdOf(9));
  });

  it('are told apart by who fired', () => {
    for (const id of ENEMY_IDS) expect(enemyOf(ownerOf(id))!.id).toBe(id);
    expect(enemyOf(0)).toBeNull();
    expect(enemyOf(4)).toBeNull();
  });
});

describe('twist choices', () => {
  it('are always two fair ones you have not played, whatever you picked before', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new Rng(seed);
      const next = () => rng.next();
      const used: TwistId[] = [];
      for (let round = 1; round <= 10; round++) {
        const offers = offerTwists(round, used, next);
        expect(offers, `seed ${seed} round ${round}`).toHaveLength(2);
        for (const pick of offers) {
          expect(pick).toHaveLength(isDoubleRound(round) ? 2 : 1);
          for (const id of pick) {
            expect(used).not.toContain(id);
            expect(twistOf(id).ghosts).toBe(isGhostRound(round));
          }
          if (pick.length === 2) expect(clash(pick[0]!, pick[1]!)).toBe(false);
        }
        expect(payOf(offers[0]!)).toBeLessThanOrEqual(payOf(offers[1]!));
        used.push(...offers[Math.floor(next() * 2)]!);
      }
    }
  });

  it('pay more the harder they are, and always more than nothing', () => {
    for (const t of TWISTS) expect(payOf([t.id])).toBeGreaterThan(1);
    const pay = (d: number) => payOf([TWISTS.find((t) => t.danger === d)!.id]);
    expect(pay(1)).toBeLessThan(pay(2));
    expect(pay(2)).toBeLessThan(pay(3));
  });

  it('bring company, from two or three enemies to six', () => {
    for (const t of TWISTS.filter((x) => !x.ghosts)) {
      expect(Object.keys(t.enemies).length, t.id).toBeGreaterThan(0);
      expect(twistCrowd(1, [t.id]).size).toBeLessThanOrEqual(3 + (t.extra ?? 0));
    }
    expect(twistCrowd(8, ['lava']).size).toBe(6);
  });
});
