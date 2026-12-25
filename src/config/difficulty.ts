import { BOSS, GHOST, ROUND, TICK_RATE, isBossRound, quotaFor } from './balance';

export type DifficultyId = 'easy' | 'medium' | 'hard';

export interface Difficulty {
  id: DifficultyId;
  name: string;
  /** Times the quotas in balance.ts. */
  quotaScale: number;
  /** Speed of everything shot at you, as a share of your own bullets. */
  bulletSpeedScale: number;
  /** After this many the oldest ghost makes way. */
  maxGhosts: number;
  /** Added to the time you get for a boss. */
  bossExtraTicks: number;
  scoreScale: number;
}

/** Medium is the game as balance.ts describes it. */
export const DIFFICULTIES: Readonly<Record<DifficultyId, Difficulty>> = {
  easy: {
    id: 'easy', name: 'Easy',
    quotaScale: 0.8, bulletSpeedScale: 0.5, maxGhosts: 6, bossExtraTicks: 10 * TICK_RATE, scoreScale: 0.75,
  },
  medium: {
    id: 'medium', name: 'Medium',
    quotaScale: 1, bulletSpeedScale: GHOST.bulletSpeedScale, maxGhosts: ROUND.maxGhosts, bossExtraTicks: 0,
    scoreScale: 1,
  },
  hard: {
    id: 'hard', name: 'Hard',
    quotaScale: 1.2, bulletSpeedScale: 0.75, maxGhosts: ROUND.maxGhosts, bossExtraTicks: -5 * TICK_RATE,
    scoreScale: 1.5,
  },
};

export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES) as DifficultyId[];

export const isDifficulty = (id: unknown): id is DifficultyId =>
  DIFFICULTY_IDS.some((known) => known === id);

export const quotaOn = (d: Difficulty, round: number): number =>
  isBossRound(round) ? 0 : Math.round(quotaFor(round) * d.quotaScale) - ROUND.quotaCut;

export const bossTicksOn = (d: Difficulty, selves: number): number =>
  BOSS.roundTicks(selves) + d.bossExtraTicks;
