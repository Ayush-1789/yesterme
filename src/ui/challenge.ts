import { isArena, type ArenaId } from '../config/arenas';
import { RULES_VERSION } from '../config/balance';
import { DAILY_RULES, isDailyRule, type DailyRuleId } from '../config/daily';
import { isDifficulty, type DifficultyId } from '../config/difficulty';
import { isMode, type ModeId } from '../config/modes';
import { FIRST_SHIP, isShip, type ShipId } from '../config/ships';
import { isTwist, type TwistId } from '../config/twists';
import { FIRST_WEAPON, isWeapon, type WeaponId } from '../config/weapons';
import { Rng } from '../sim/math';
import { dayNumber } from './history';

/** A run somebody else has played, to be played again from the same seed. */
export interface Challenge {
  seed: number;
  score: number;
  round: number;
  difficulty: DifficultyId;
  mode: ModeId;
  /** You fly what they flew, whether you own it or not. */
  ship: ShipId;
  /** What an Obsession run is about. */
  twist: TwistId | null;
  /** Where Classic is played, if not in the plain arena. */
  arena: ArenaId | null;
  /** The special rule, if this is a daily challenge. */
  rule: DailyRuleId | null;
  weapon: WeaponId;
  /** False if the rules changed since, so the run will not be quite the same. */
  sameRules: boolean;
}

type Extra = 'ship' | 'twist' | 'arena' | 'rule' | 'weapon';

/** Goes in a link as ?run=... The score in it is a boast, not a proof. */
export const challengeCode = (c: Omit<Challenge, 'sameRules' | Extra> & Partial<Pick<Challenge, Extra>>): string =>
  [
    c.seed.toString(36), c.score, c.round, RULES_VERSION,
    // Left out for medium, Classic and the Dart, like in links from before there was a choice.
    ...(c.difficulty === 'medium' ? [] : [c.difficulty]),
    ...(c.mode === 'classic' ? [] : [c.mode]),
    ...[c.twist, c.arena, c.rule].filter((id) => id != null),
    ...(!c.ship || c.ship === FIRST_SHIP ? [] : [c.ship]),
    ...(!c.weapon || c.weapon === FIRST_WEAPON ? [] : [c.weapon]),
  ].join('-');

/** Null for anything that is not a well-formed code: links get cut off and edited. */
export function parseChallenge(code: string | null): Challenge | null {
  const m = /^([0-9a-z]{1,7})-(\d{1,9})-(\d{1,3})-(\d{1,4})((?:-[a-zA-Z]+){0,5})$/.exec(code ?? '');
  if (!m) return null;
  const seed = parseInt(m[1]!, 36);
  const round = Number(m[3]);
  const extras = m[5]!.split('-').slice(1);
  const difficulty = extras.find(isDifficulty) ?? 'medium';
  const mode = extras.find(isMode) ?? 'classic';
  const ship = extras.find(isShip) ?? FIRST_SHIP;
  const twist = extras.find(isTwist) ?? null;
  const arena = extras.find(isArena) ?? null;
  const rule = extras.find(isDailyRule) ?? null;
  const weapon = extras.find(isWeapon) ?? FIRST_WEAPON;
  const known: unknown[] = [difficulty, mode, ship, twist, arena, rule, weapon];
  if (!extras.every((e) => known.includes(e)) || (twist !== null) !== (mode === 'obsession')) return null;
  if ((arena || rule) && mode !== 'classic' || (arena && rule)) return null;
  if (seed < 1 || seed > 0xffffffff || round < 1) return null;
  return { seed, score: Number(m[2]), round, difficulty, mode, ship, twist, arena, rule, weapon, sameRules: Number(m[4]) === RULES_VERSION };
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

/** What is special about a day. Every rule has its turn before one comes back, and never two days in a row. */
export function ruleOn(day: string): DailyRuleId {
  const n = dayNumber(day);
  const size = DAILY_RULES.length;
  const order = (turn: number): DailyRuleId[] => {
    const rng = new Rng(turn + 1);
    const pool = DAILY_RULES.map((r) => r.id);
    return DAILY_RULES.map(() => pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!);
  };
  const turn = Math.floor(n / size);
  const today = order(turn);
  // The last of one turn must not open the next.
  if (today[0] === order(turn - 1)[size - 1]) today.unshift(...today.splice(1, 1));
  return today[((n % size) + size) % size]!;
}

/** 2026-12-25 as 25 December 2026. */
export const dayName = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
