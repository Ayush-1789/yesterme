import { TICK_RATE } from './balance';
import type { UpgradeId } from './upgrades';

const sec = (s: number) => Math.round(s * TICK_RATE);

export type WeaponId = 'blaster' | 'shotgun' | 'beam' | 'blade';

/** What you shoot with for a whole run. Your ghosts shoot with it too. */
export interface Weapon {
  id: WeaponId;
  name: string;
  help: string;
  /** What it means to meet it in the hands of a ghost. */
  ghost: string;
  /** Times the numbers of a plain shot in balance.ts. */
  damage: number;
  range: number;
  cooldown: number;
  pace: number;
  /** Bullets in one shot, the aim steps between them, and how many a ghost fires across the same angle. */
  pellets: number;
  spread: number;
  hostilePellets: number;
  /** Width of its shots, yours and those of your ghosts. Null: that of a plain bullet. */
  radius: number | null;
  hostileRadius: number | null;
  /** Speed it throws you back at. */
  kick: number;
  /** Upgrades that would do nothing for it. They are never on offer. */
  useless: readonly UpgradeId[];
}

const PLAIN = {
  damage: 1, range: 1, cooldown: 1, pace: 1, pellets: 1, spread: 0, hostilePellets: 1, radius: null, hostileRadius: null,
  kick: 0, useless: [],
} as const;

export const WEAPONS: Readonly<Record<WeaponId, Weapon>> = {
  blaster: {
    ...PLAIN, id: 'blaster', name: 'Blaster',
    help: 'A steady stream of bullets.', ghost: 'Your ghosts fire the same stream.',
  },
  shotgun: {
    ...PLAIN, id: 'shotgun', name: 'Shotgun',
    help: 'Seven pellets at once. Deadly up close, useless from afar.', ghost: 'Your ghosts fire fans of four.',
    damage: 0.9, range: 0.7, cooldown: 3, pellets: 7, spread: 22, hostilePellets: 4, radius: 7, kick: 1.5,
  },
  beam: {
    ...PLAIN, id: 'beam', name: 'Charge beam',
    help: 'Hold to charge, let go to fire a beam through everything. It fires by itself when full.',
    ghost: 'Your ghosts fire beams after a warning line.',
    range: 1.25, radius: 9, useless: ['ricochet', 'piercer', 'seeker'],
  },
  blade: {
    ...PLAIN, id: 'blade', name: 'Boomerang blade',
    help: 'Cuts through everything on its way out and again on its way back. Catch it to throw again at once.',
    ghost: 'Your ghosts’ blades come back too, so watch behind you.',
    damage: 1.25, range: 0.75, cooldown: 4.2, pace: 0.85, radius: 13, hostileRadius: 9, useless: ['piercer'],
  },
};
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const FIRST_WEAPON: WeaponId = 'blaster';
export const isWeapon = (id: unknown): id is WeaponId => WEAPON_IDS.some((known) => known === id);

/** Times are ticks, distances pixels. */
export const WEAPON = {
  beam: {
    /** Ticks to a full charge, and the pause after each beam. */
    full: 40, rest: 6,
    /** Times the damage of a plain shot: at once, and what a full charge adds. It grows with the square of the charge. */
    least: 0.5, most: 3,
    /** Between two beams of the same ghost. */
    ghostRest: sec(1.6),
  },
  /** You catch a blade this close to you. It gives up looking for you after so long. */
  blade: { catch: 24, back: sec(4) },
} as const;
