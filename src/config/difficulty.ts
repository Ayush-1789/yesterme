import { BOSS, GHOST, ROUND, TICK_RATE } from './balance';
import { MODES, type Mode } from './modes';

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
  /** Speed of computer-controlled ghosts and of what twists throw at you. */
  enemyPace: number;
  /** Taken off the size of every crowd of them. */
  fewerEnemies: number;
}

/** Medium is the game as balance.ts describes it. */
export const DIFFICULTIES: Readonly<Record<DifficultyId, Difficulty>> = {
  easy: {
    id: 'easy', name: 'Easy',
    quotaScale: 0.8, bulletSpeedScale: 0.5, maxGhosts: 6, bossExtraTicks: 10 * TICK_RATE, scoreScale: 0.75,
    enemyPace: 0.85, fewerEnemies: 1,
  },
  medium: {
    id: 'medium', name: 'Medium',
    quotaScale: 1, bulletSpeedScale: GHOST.bulletSpeedScale, maxGhosts: ROUND.maxGhosts, bossExtraTicks: 0,
    scoreScale: 1, enemyPace: 1, fewerEnemies: 0,
  },
  hard: {
    id: 'hard', name: 'Hard',
    quotaScale: 1.15, bulletSpeedScale: 0.75, maxGhosts: ROUND.maxGhosts, bossExtraTicks: -5 * TICK_RATE,
    scoreScale: 1.5, enemyPace: 1.15, fewerEnemies: 0,
  },
};

export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES) as DifficultyId[];

export const isDifficulty = (id: unknown): id is DifficultyId =>
  DIFFICULTY_IDS.some((known) => known === id);

/** share: how much of it a twist leaves. */
export const quotaOn = (d: Difficulty, round: number, mode: Mode = MODES.classic, share = 1): number =>
  mode.isBoss(round) ? 0 : Math.round(mode.quota(round) * d.quotaScale * share) - ROUND.quotaCut + (mode.extra ?? 0);

export const bossTicksOn = (d: Difficulty, selves: number): number =>
  BOSS.roundTicks(selves) + d.bossExtraTicks;
