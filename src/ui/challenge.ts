import { RULES_VERSION } from '../config/balance';
import { isDifficulty, type DifficultyId } from '../config/difficulty';
import { isMode, type ModeId } from '../config/modes';

/** A run somebody else has played, to be played again from the same seed. */
export interface Challenge {
  seed: number;
  score: number;
  round: number;
  difficulty: DifficultyId;
  mode: ModeId;
  /** False if the rules changed since, so the run will not be quite the same. */
  sameRules: boolean;
}

/** Goes in a link as ?run=... The score in it is a boast, not a proof. */
export const challengeCode = (c: Omit<Challenge, 'sameRules'>): string =>
  [
    c.seed.toString(36), c.score, c.round, RULES_VERSION,
    // Left out for medium and Classic, like in links from before there was a choice.
    ...(c.difficulty === 'medium' ? [] : [c.difficulty]),
    ...(c.mode === 'classic' ? [] : [c.mode]),
  ].join('-');

/** Null for anything that is not a well-formed code: links get cut off and edited. */
export function parseChallenge(code: string | null): Challenge | null {
  const m = /^([0-9a-z]{1,7})-(\d{1,9})-(\d{1,3})-(\d{1,4})(?:-([a-z]+))?(?:-([a-z]+))?$/.exec(code ?? '');
  if (!m) return null;
  const seed = parseInt(m[1]!, 36);
  const round = Number(m[3]);
  const extras = [m[5], m[6]].filter((e) => e !== undefined);
  const difficulty = extras.find(isDifficulty) ?? 'medium';
  const mode = extras.find(isMode) ?? 'classic';
  if (!extras.every((e) => e === difficulty || e === mode) || seed < 1 || seed > 0xffffffff || round < 1) return null;
  return { seed, score: Number(m[2]), round, difficulty, mode, sameRules: Number(m[4]) === RULES_VERSION };
}

/** The player's own calendar day, as 2026-12-25. */
export function dayOf(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Everyone who plays on this day gets this seed. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const c of `yesterme ${day}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) || 1;
}

/** 2026-12-25 as 25 December 2026. */
export const dayName = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
