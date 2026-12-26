import { ROUND, isBossRound, quotaFor } from './balance';
import { TITAN_IDS } from './bosses';
import { ENEMIES, ENEMY_IDS, type EnemyId } from './enemies';

export type ModeId = 'classic' | 'twist' | 'obsession' | 'endless' | 'rush';

export interface Mode {
  id: ModeId;
  name: string;
  pitch: string;
  ends: string;
  /** The round that ends the run, or null to go on until you die or bank. */
  final: number | null;
  isBoss(round: number): boolean;
  /** Cores to collect, on medium and before ROUND.quotaCut. */
  quota(round: number): number;
  /** Cores on top of that, the same on every difficulty. */
  extra?: number;
  /** Its first rounds are as in OPENING. */
  opens?: boolean;
  /**
   * Rounds have a clock. Without one, the arena never empties: a round is the stretch from
   * one upgrade to the next, it ends the moment you have its cores, and play goes on from there.
   */
  timed: boolean;
  /** Your past rounds that stay around, at most. */
  keeps: number;
}

const TWIST_QUOTAS = [12, 15, 19, 21, 23, 25, 27, 30, 29, 0];

export const MODES: Readonly<Record<ModeId, Mode>> = {
  classic: {
    id: 'classic', name: 'Classic',
    pitch: 'Fight ghosts of your own past rounds.',
    ends: 'Beat the round 10 boss',
    final: ROUND.final, isBoss: isBossRound, quota: quotaFor, extra: ROUND.classicExtra, opens: true, timed: true, keeps: ROUND.maxGhosts,
  },
  twist: {
    id: 'twist', name: 'Twist',
    pitch: 'Every round breaks a rule, and you choose which one.',
    ends: 'Beat the round 10 boss',
    final: ROUND.final, isBoss: (round) => round === ROUND.final,
    quota: (round) => TWIST_QUOTAS[round - 1] ?? 0, timed: true, keeps: ROUND.maxGhosts,
  },
  obsession: {
    id: 'obsession', name: 'Obsession',
    pitch: 'Pick one of the 17 twists and live with it for the whole run. The arena changes on the way.',
    ends: 'Beat the round 10 boss',
    final: ROUND.final, isBoss: (round) => round === ROUND.final,
    quota: (round) => TWIST_QUOTAS[round - 1] ?? 0, timed: true, keeps: ROUND.maxGhosts,
  },
  endless: {
    id: 'endless', name: 'Endless',
    pitch: 'No rounds and no clock. Every few cores bring an upgrade, every fifth stretch a boss, and every boss a new arena.',
    ends: 'Play until you die or bank',
    final: null, isBoss: isBossRound, timed: false,
    quota: (round) => {
      if (isBossRound(round)) return 0;
      const n = round - Math.floor(round / ROUND.bossEvery);
      return Math.round(15 + 2 * n + (n * n) / 5);
    },
    // Each boss is made of the stretches since the last one.
    keeps: ROUND.bossEvery - 1,
  },
  rush: {
    id: 'rush', name: 'Boss Rush',
    pitch: 'All five special bosses back to back, with an upgrade after each. The clock never stops.',
    ends: 'Beat all five, as fast as you can',
    final: TITAN_IDS.length, isBoss: () => true, quota: () => 0, timed: false, keeps: 0,
  },
};

export const MODE_IDS = Object.keys(MODES) as ModeId[];
export const isMode = (id: unknown): id is ModeId => MODE_IDS.some((known) => known === id);

/** Who turns up in a round, and how many at once. */
export interface Crowd {
  /** The most of each kind at the same time. */
  kinds: Partial<Record<EnemyId, number>>;
  size: number;
  /** 0 is as ENEMIES describes them. */
  tough: number;
}

/** Endless: a random mix of what has joined so far. Anything new is always in it. */
export function endlessCrowd(round: number, next: () => number): Crowd {
  const known = ENEMY_IDS.filter((id) => ENEMIES[id].from > 0 && ENEMIES[id].from <= round);
  const picked = known.filter((id) => ENEMIES[id].from === round);
  const rest = known.filter((id) => !picked.includes(id));
  const want = Math.min(known.length, round < 3 ? 2 : round < 8 ? 3 : round < 16 ? 4 : 6);
  // Your upgrades add up, so past the tenth stretch they have to grow faster than before.
  const late = Math.max(0, round - 10);
  while (picked.length < want) picked.push(...rest.splice(Math.floor(next() * rest.length), 1));
  const kinds = Object.fromEntries(picked.map((id) => [id, ENEMIES[id].most]));
  // Thieves and Snipers alone would leave you in peace.
  if (picked.every((id) => id === 'thief' || id === 'sniper')) kinds.chaser = ENEMIES.chaser.most;
  return {
    kinds,
    size: Math.min(14, 2 + Math.floor(round / 2.5)),
    tough: Math.floor(round / 2.5 + (late * late) / 5),
  };
}
