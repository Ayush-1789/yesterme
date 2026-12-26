import { TICK_RATE } from './balance';
import type { TwistId } from './twists';

const sec = (s: number) => Math.round(s * TICK_RATE);

export type DropId = 'giant' | 'flame' | 'speed';

/** Something that lies around for a moment and makes you far too strong for another. */
export interface DropInfo {
  id: DropId;
  name: string;
  /** What to shout when you pick it up. */
  help: string;
  color: number;
  /** Twists it would do nothing under, or break. */
  clashes: readonly TwistId[];
}

export const DROPS: Readonly<Record<DropId, DropInfo>> = {
  giant: {
    id: 'giant', name: 'Giant', help: 'Giant! Nothing can hurt you: crush them', color: 0x4dffa6,
    clashes: ['twins', 'noGuns'],
  },
  flame: {
    id: 'flame', name: 'Flamethrower', help: 'Flamethrower! Shoot to burn everything in front of you', color: 0xff7a2f,
    clashes: ['twins', 'noGuns', 'hotCore', 'oneBullet'],
  },
  speed: {
    id: 'speed', name: 'Overdrive', help: 'Overdrive! Triple speed, double shots, and bullets can’t touch you', color: 0xffffff,
    clashes: ['shrink'],
  },
};

export const DROP_IDS = Object.keys(DROPS) as DropId[];

/** Distances are pixels, times are ticks, aim is in steps, 1024 to a full turn. */
export const DROP = {
  /** The first of a round comes after about this long, give or take. In a boss fight, later. */
  first: [sec(6), sec(12)], boss: [sec(11), sec(17)],
  /** From the end of one to the next. */
  again: [sec(16), sec(24)],
  /** How long it lies there, and how long it works. */
  life: sec(7), lasts: sec(8), blinks: sec(1.5),
  radius: 24,
  /** It never lands closer to you than this. Of so many spots, it takes the one closest to danger. */
  fromYou: 260, tries: 10, wallMargin: 70,
  /** Out of harm's way once it wears off. */
  safe: sec(0.6),
  giant: { radius: 46, damage: 4, every: 10 },
  /** Damage is a share of one of your shots. */
  flame: { reach: 215, half: 75, damage: 0.8, every: 4 },
  speed: { speed: 3, fire: 2 },
} as const;
