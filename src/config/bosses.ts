import { TICK_RATE } from './balance';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Bosses of their own kind, for Twist and Endless. The other one is made of your ghosts. */
export type TitanId = 'colossus' | 'overseer' | 'hive' | 'serpent' | 'warden';

export interface TitanInfo {
  id: TitanId;
  name: string;
  /** How to beat it, for the card before the fight. */
  help: string;
  color: number;
  /** Times the hit points of bosses at that point of a run: some are harder to hit. */
  hp: number;
}

export const TITANS: Readonly<Record<TitanId, TitanInfo>> = {
  colossus: {
    id: 'colossus', name: 'The Colossus', color: 0x3fe0a0, hp: 1.6,
    help: 'A giant Splitter. It breaks into two, then four, then eight. The smaller the pieces, the faster they are.',
  },
  overseer: {
    id: 'overseer', name: 'The Overseer', color: 0xc06bff, hp: 1.05,
    help: 'A master Sniper. It fills the arena with aiming lines. Find the gap before they flash white.',
  },
  hive: {
    id: 'hive', name: 'The Hive', color: 0xffb13d, hp: 3,
    help: 'Its cells send out small Chasers and block your shots. Break them to get at the core, before they grow back.',
  },
  serpent: {
    id: 'serpent', name: 'The Serpent', color: 0xff5a7a, hp: 0.62,
    help: 'Only the bright tip of its tail can be hurt. The shorter it gets, the faster it hunts you.',
  },
  warden: {
    id: 'warden', name: 'The Warden', color: 0x5b9dff, hp: 0.62,
    help: 'Its shield has one gap, and that is where it shoots from. When it glows, only the gap is safe.',
  },
};

export const TITAN_IDS = Object.keys(TITANS) as TitanId[];
export const isTitan = (id: unknown): id is TitanId => TITAN_IDS.some((known) => known === id);

/** Boss Rush: all of them in a row, against the clock. */
export const RUSH = {
  /** You start without any upgrades, so they start out weaker too. */
  hp: (nth: number) => 70 + 55 * nth,
  /** Hearts you get back for each: there is no other round to recover in. */
  heals: 2,
  /** Beat one faster than this, and every tick you save is worth this many points. */
  par: sec(75), perTick: 1,
} as const;

/** Every number of every one of them. Distances are pixels, times are ticks, aim is in steps. */
export const TITAN = {
  /** Before difficulty has its say. */
  hp: (round: number) => 90 * round - 200,
  roundTicks: sec(65),
  /** For breaking a piece, and for beating it. */
  partScore: 150, score: 3500,
  grace: sec(1.2),
  colossus: {
    radius: [62, 42, 28, 18], speed: [perSec(120), perSec(165), perSec(205), perSec(245)],
    /** How often each size fires, and how many ways. The smallest only run. */
    every: [sec(1.6), sec(2.1), sec(2.6), 0], ways: [20, 11, 3, 0], warn: sec(0.55), range: 620,
    /** At a wall it turns to you, give or take this much. */
    miss: 120, throwOut: 9,
  },
  overseer: {
    radius: 26, speed: perSec(100), near: 260, far: 430, rest: sec(0.7), lock: sec(0.38), width: 9,
    fan: { warn: sec(0.95), lines: 9, apart: 62, sway: 0.55 },
    grid: { warn: sec(1.1), apart: 128 },
    cross: { warn: sec(1.05), arms: 6, turn: 0.9 },
    aimed: { warn: sec(0.7), shots: 3, again: sec(0.5), turn: 12 },
    orbs: { count: 11, pace: 0.55, range: 620 },
    /** Below this share of its hit points it does two things at once. */
    rage: 0.6,
  },
  hive: {
    radius: 30, speed: perSec(48), cells: 6, cellRadius: 17, orbit: 74, turn: 1.6, cellShare: 0.1,
    /** Someone new comes out this often, up to so many at once. */
    every: sec(0.75), most: 10, regrow: sec(5), ring: sec(1.15), ways: 14, range: 560,
  },
  serpent: {
    head: 23, body: 17, parts: 10, apart: 31, speed: perSec(195), faster: 0.045, turn: 7, tailShare: 0.055,
    lunge: { every: sec(4.6), warn: sec(0.6), ticks: sec(0.45), speed: perSec(640) },
    shot: sec(1.4), range: 430,
  },
  warden: {
    radius: 58, speed: perSec(72), gap: 250, turn: 2.3, angry: 3.4, turnsFor: sec(4.5),
    stream: 10, range: 520,
    slam: { every: sec(6.5), warn: sec(1.1), bullets: 40, range: 760 },
  },
} as const;
