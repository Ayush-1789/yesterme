import { ROUND, isBossRound, quotaFor } from './balance';
import { ENEMIES, ENEMY_IDS, type EnemyId } from './enemies';

export type ModeId = 'classic' | 'twist' | 'endless';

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
  /** Your past rounds that stay around, at most. */
  keeps: number;
}

const TWIST_QUOTAS = [10, 13, 16, 18, 20, 22, 24, 27, 26, 0];

export const MODES: Readonly<Record<ModeId, Mode>> = {
  classic: {
    id: 'classic', name: 'Classic',
    pitch: 'Fight ghosts of your own past rounds.',
    ends: 'Beat the round 10 boss',
    final: ROUND.final, isBoss: isBossRound, quota: quotaFor, keeps: ROUND.maxGhosts,
  },
  twist: {
    id: 'twist', name: 'Twist',
    pitch: 'Every round breaks a rule, and you choose which one.',
    ends: 'Beat the round 10 boss',
    final: ROUND.final, isBoss: (round) => round === ROUND.final,
    quota: (round) => TWIST_QUOTAS[round - 1] ?? 0, keeps: ROUND.maxGhosts,
  },
  endless: {
    id: 'endless', name: 'Endless',
    pitch: 'New enemies that keep getting tougher, and you as the boss every 5 rounds.',
    ends: 'Play until you die or bank',
    final: null, isBoss: isBossRound,
    quota: (round) => {
      if (isBossRound(round)) return 0;
      const n = round - Math.floor(round / ROUND.bossEvery);
      return Math.round(9 + 3 * n + (n * n) / 8);
    },
    // Each boss is made of the rounds since the last one.
    keeps: ROUND.bossEvery - 1,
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
  const want = Math.min(known.length, round < 3 ? 2 : round < 8 ? 3 : 4);
  while (picked.length < want) picked.push(...rest.splice(Math.floor(next() * rest.length), 1));
  const kinds = Object.fromEntries(picked.map((id) => [id, ENEMIES[id].most]));
  // Thieves and Snipers alone would leave you in peace.
  if (picked.every((id) => id === 'thief' || id === 'sniper')) kinds.chaser = ENEMIES.chaser.most;
  return {
    kinds,
    size: Math.min(8, 2 + Math.floor(round / 2.5)),
    tough: Math.floor(round / 2.5),
  };
}
