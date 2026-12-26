import { ARENA_IDS, type ArenaId } from './arenas';
import { TICK_RATE } from './balance';
import { TITANS, TITAN_IDS, type TitanId, type TitanInfo } from './bosses';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Ghosts flown by the computer. Mines are not ghosts, but you meet them the same way. */
export type EnemyId = 'chaser' | 'sniper' | 'splitter' | 'thief' | 'shielder' | 'lurker' | 'hunter' | 'mine';

export interface Enemy {
  id: EnemyId;
  name: string;
  /** What it does, for the cards before a round. */
  help: string;
  hp: number;
  radius: number;
  /** Pixels per tick. */
  speed: number;
  /** What killing it counts for, in cores. */
  worth: number;
  /** Stretch of Endless from which it can turn up. 0: never by itself. */
  from: number;
  /** How much of a crowd one of these makes up for. */
  most: number;
}

export const ENEMIES: Readonly<Record<EnemyId, Enemy>> = {
  chaser: {
    id: 'chaser', name: 'Chaser', help: 'Runs straight at you.',
    hp: 6, radius: 13, speed: perSec(185), worth: 3, from: 1, most: 8,
  },
  sniper: {
    id: 'sniper', name: 'Sniper', help: 'Aims from far away, then fires one fast shot.',
    hp: 6, radius: 14, speed: perSec(110), worth: 3, from: 2, most: 3,
  },
  thief: {
    id: 'thief', name: 'Thief', help: 'Steals cores. Kill it to get them back.',
    hp: 4, radius: 13, speed: perSec(200), worth: 3, from: 3, most: 2,
  },
  splitter: {
    id: 'splitter', name: 'Splitter', help: 'Breaks into two small Chasers.',
    hp: 10, radius: 18, speed: perSec(95), worth: 3, from: 4, most: 3,
  },
  shielder: {
    id: 'shielder', name: 'Shielder', help: 'Blocks shots from the front. Get behind it, or shoot its shield to pieces.',
    hp: 8, radius: 17, speed: perSec(105), worth: 3, from: 6, most: 3,
  },
  lurker: {
    id: 'lurker', name: 'Lurker', help: 'Hides, then lunges when you get near.',
    hp: 6, radius: 15, speed: perSec(55), worth: 3, from: 7, most: 3,
  },
  hunter: {
    id: 'hunter', name: 'Hunter', help: 'Can’t be killed. Lure it into a mine to stun it.',
    hp: 1, radius: 17, speed: perSec(135), worth: 0, from: 0, most: 1,
  },
  mine: {
    id: 'mine', name: 'Mine', help: 'Explodes when you get near.',
    hp: 0, radius: 10, speed: 0, worth: 0, from: 0, most: 0,
  },
};

export const ENEMY_IDS = Object.keys(ENEMIES) as EnemyId[];

/** Everything that gets introduced before you first face it: enemies, and what your past makes of you. */
export type Threat = EnemyId | 'ghost' | 'boss' | TitanId | ArenaId;
export const THREATS: readonly Threat[] = [...ENEMY_IDS, 'ghost', 'boss', ...TITAN_IDS, ...ARENA_IDS];

/**
 * Bullets, bombs and hits remember who they came from by number. Your ghosts use the
 * round they were recorded in, so everything else is below zero, and 0 is you or the boss.
 */
export const OWNER = { shadow: -1, echo: -2, mirror: -3, friend: -4, arena: -5, surprise: -6, fake: -7, enemies: -10, titans: -30 } as const;

export const ownerOf = (id: EnemyId): number => OWNER.enemies - ENEMY_IDS.indexOf(id);
export const enemyOf = (owner: number): Enemy | null => {
  const id = ENEMY_IDS[OWNER.enemies - owner];
  return id ? ENEMIES[id] : null;
};

export const titanOwner = (id: TitanId): number => OWNER.titans - TITAN_IDS.indexOf(id);
export const titanOfOwner = (owner: number): TitanInfo | null => {
  const id = TITAN_IDS[OWNER.titans - owner];
  return id ? TITANS[id] : null;
};

/** How each of them behaves. Aim is in steps, 1024 to a full turn. */
export const BRAIN = {
  /** Each step of toughness adds this share. Speeds stop growing at the last one. */
  tougher: {
    hp: 0.6, speed: 0.07, shots: 0.06, fastest: 8,
    /** Steps from which Chasers shoot too, and Splitters and Shielders fire a fan. */
    armed: 3, fan: 3, spread: 70,
    /** Every this many steps, Snipers fire once more in a row. */
    burst: 3,
  },
  chaser: { turn: 10, every: sec(2.6), range: 420 },
  /** The two halves of a Splitter. */
  small: { hp: 2, radius: 9, speed: perSec(225), worth: 1, throwOut: 7 },
  sniper: {
    near: 330, far: 520, turn: 14, aim: sec(1.1), lock: sec(0.35), rest: sec(1.4), again: sec(0.4),
    /** Times the speed of other bullets shot at you. */
    pace: 1.8, range: 1500, radius: 6,
  },
  splitter: { turn: 7, every: sec(2.2), range: 520 },
  thief: { turn: 26, grab: 24, loaded: 0.75 },
  /** Turns slowly, which is how you get behind it. Blocks within this many steps of its aim. */
  shielder: { turn: 3, every: sec(2.4), blocks: 200, range: 560,
    /** Damage its shield takes before it breaks: five plain shots. Then it reels for a moment. */
    shield: 10, reels: sec(0.8),
  },
  lurker: {
    sight: 185, warn: sec(0.5), lunge: sec(0.42), speed: perSec(640), rest: sec(1.3),
    /** How much faster it creeps towards the sound of your gun. */
    drawn: 2.2,
  },
  hunter: { turn: 9, perCore: perSec(5), most: perSec(300), stun: sec(3) },
  /** Ships of the same crowd keep this far apart. */
  apart: 44,
  knock: 14,
} as const;

export const CROWD = {
  /** Warning before one appears, and the pause before the next. Tougher ones follow each other faster. */
  warn: sec(0.8),
  pause: sec(1.1),
  afterKill: sec(2.2),
  hurry: 0.12,
  minDist: 300,
} as const;
