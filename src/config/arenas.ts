import { TICK_RATE } from './balance';
import type { TwistId } from './twists';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

export type ArenaId = 'bumpers' | 'wormholes' | 'clockwork' | 'embers' | 'grinder';

/** Somewhere other than the plain, empty arena. Each one is a danger of its own. */
export interface ArenaInfo {
  id: ArenaId;
  name: string;
  /** What is in it and what can hurt you, for cards. */
  help: string;
  /** One line while you play. */
  hint: string;
  /** Times all points. */
  pay: number;
  color: number;
  /** Obsessions it would be unfair or pointless with. */
  clashes: readonly TwistId[];
}

export const ARENAS: Readonly<Record<ArenaId, ArenaInfo>> = {
  bumpers: {
    id: 'bumpers', name: 'Bumpers', pay: 1.25, color: 0xff5fd2,
    help: 'Bumpers fling you away and bounce every bullet. Hit one too often and it bursts into bullets.',
    hint: 'Shots charge the bumpers until they burst',
    clashes: ['twins', 'rewind', 'hole', 'shrink'],
  },
  wormholes: {
    id: 'wormholes', name: 'Wormholes', pay: 1.25, color: 0x9d7bff,
    help: 'Two pairs of circling wormholes carry ships and bullets across. One shot goes in, three come out.',
    hint: 'One shot goes in, three come out. Theirs too',
    clashes: ['twins', 'rewind', 'hole', 'shrink', 'oneBullet'],
  },
  clockwork: {
    id: 'clockwork', name: 'Clockwork', pay: 1.25, color: 0xff8a5c,
    help: 'Two burning clock hands sweep the arena. When the clock strikes, they turn the other way. Dash through them.',
    hint: 'Dash through the hands. They turn around when they flash',
    clashes: ['twins', 'hole', 'lasers', 'shrink', 'blackout', 'lava'],
  },
  embers: {
    id: 'embers', name: 'Embers', pay: 1.25, color: 0xff7a2f,
    help: 'Your own path catches fire behind you. Only a dash leaves a gap, and gets you across.',
    hint: 'Your path burns behind you. Dash to cross it',
    clashes: ['twins', 'blackout', 'lava', 'hole'],
  },
  grinder: {
    id: 'grinder', name: 'Grinder', pay: 1.25, color: 0xffa33a,
    help: 'Three belts carry you, enemies and cores into grinders at the walls. Every few seconds they change direction.',
    hint: 'Smash the cores before the grinders do',
    clashes: ['twins', 'hole', 'shrink', 'noGuns'],
  },
};

export const ARENA_IDS = Object.keys(ARENAS) as ArenaId[];
export const isArena = (id: unknown): id is ArenaId => ARENA_IDS.some((known) => known === id);

/** Every number of every arena. Distances are pixels, times are ticks, aim is in steps, 1024 to a full turn. */
export const ARENA_RULES = {
  bumpers: {
    spots: [[640, 360, 54], [330, 195, 40], [950, 195, 40], [330, 525, 40], [950, 525, 40]],
    /** Speed you are thrown away at. */
    fling: 15,
    /** Hits until one bursts, the warning before it does, and what it lets out. */
    hits: 14, warn: sec(0.8), bullets: 10, range: 520, rest: sec(1.5),
    /** A bullet gets this much more range from a bounce, until it has flown for this long in all. */
    rangeAfter: 260, longest: sec(3),
  },
  wormholes: {
    radius: 42, orbitX: 430, orbitY: 225,
    /** How far they circle per tick. */
    turn: 1024 / sec(36),
    /** Aim steps between the three that come out, the damage of the extra two, and the range all have left. */
    fan: 55, extraDamage: 0.5, rangeAfter: 420,
    safe: sec(0.25),
  },
  clockwork: {
    /** Length and steps per tick of each hand. They turn against each other. */
    hands: [[560, 1024 / sec(13)], [330, -1024 / sec(17)]],
    width: 7, strikes: sec(9), warn: sec(1), first: sec(1),
    /** Each round makes them this much faster. */
    perRound: 0.03, most: 1.3,
  },
  embers: {
    /** Distance between two of them. */
    apart: 24, radius: 8,
    /** They catch fire after this long, but never while you are still this close. */
    lights: sec(0.6), near: 42,
    life: sec(3.8), perRound: sec(0.12), mostRounds: 12,
  },
  grinder: {
    lanes: 3, speed: perSec(105), perRound: 0.02, most: 1.3, turns: sec(8), warn: sec(1),
    /** Width of the teeth at either wall. */
    teeth: 24, knock: 17, enemies: 0.6,
  },
} as const;
