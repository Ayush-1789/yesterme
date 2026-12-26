import { TICK_RATE } from './balance';
import type { TwistId } from './twists';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Something that happens in the middle of a Twist round, without being asked for. */
export type SurpriseId = 'meteors' | 'rush' | 'bounty' | 'gravity' | 'storm' | 'rage' | 'fakes';

/**
 * Fake cores, and nothing else in any mode: whoever sees this colour must know what it means.
 * A test looks for others that come close.
 */
export const FAKE_COLOR = 0x8cff00;

export interface SurpriseInfo {
  id: SurpriseId;
  /** What to shout when it starts. */
  help: string;
  color: number;
  /** Twists it would be unfair or pointless with. */
  clashes: readonly TwistId[];
}

export const SURPRISES: Readonly<Record<SurpriseId, SurpriseInfo>> = {
  meteors: { id: 'meteors', help: 'Meteor shower! They crush enemies too', color: 0xff7a2f, clashes: ['blackout'] },
  rush: {
    id: 'rush', help: 'Core rush! Smash them before they burst', color: 0xffe27a,
    clashes: ['blackout', 'oneBullet', 'hotCore', 'noGuns', 'reversal'],
  },
  bounty: {
    id: 'bounty', help: 'Bounty! Break the marked one before it blows', color: 0xff5fd2,
    clashes: ['blackout', 'reversal', 'hunted'],
  },
  gravity: {
    id: 'gravity', help: 'Gravity flip! Everything falls sideways, bullets too', color: 0x8fb4ff,
    clashes: ['hole', 'shrink', 'twins', 'rewind', 'blackout'],
  },
  storm: {
    id: 'storm', help: 'Thunderstorm! Remember what the lightning shows you', color: 0xdfe8ff,
    clashes: ['blackout', 'lava', 'hole', 'lasers', 'shrink', 'noGuns', 'oneBullet', 'hotCore', 'twins', 'reversal'],
  },
  rage: {
    id: 'rage', help: 'Rage! They all come straight for you', color: 0xff3b4e,
    clashes: ['blackout', 'hunted', 'rewind', 'reversal'],
  },
  fakes: {
    id: 'fakes', help: 'Fake cores! Any stray shot sets off the green ones', color: FAKE_COLOR,
    clashes: ['blackout', 'hotCore', 'noGuns', 'reversal'],
  },
};
export const SURPRISE_IDS = Object.keys(SURPRISES) as SurpriseId[];

/** Distances are pixels, times are ticks, aim is in steps, 1024 to a full turn. */
export const SURPRISE = {
  /** At most one a round, this likely. Late, when the arena starts to feel safe. */
  chance: 0.8, first: [sec(9), sec(13)],
  meteors: { lasts: sec(6), every: 20, fuse: sec(1.1), radius: 76, damage: 6, atYou: 3 },
  /** Cores that do not fight back until their time is up. */
  rush: { cores: 8, hp: 2, lasts: sec(7), blinks: sec(1.8), bullets: 5, range: 300, fromYou: 150, wallMargin: 60 },
  /** worth: cores on top of what a kill counts for. */
  bounty: { lasts: sec(9), blinks: sec(2), worth: 4, bullets: 16, range: 460 },
  /**
   * Pulls one way, and halfway through the other. warn: arrows show the way for this long first.
   * bullets: what it adds to their speed each tick. Your own drift with it too.
   */
  gravity: { lasts: sec(8), warn: sec(1), you: perSec(135), enemies: perSec(70), cores: perSec(40), bullets: 0.055, coreGap: 60 },
  /** Dark, but for a little around you and the flashes. shows: how long you see everything. */
  storm: { lasts: sec(8), light: 105, every: [sec(1), sec(1.7)], shows: sec(0.4) },
  /**
   * Early, while they are all still there. warn: they glow before they come. Your ghosts leave
   * their paths and then hurry back to them. In other rounds, more enemies join in.
   */
  rage: {
    first: [sec(3), sec(5)], lasts: sec(5.8), warn: sec(0.8), speed: perSec(235), faster: 1.35, turn: 12, apart: 46,
    /** A ghost shoots at you at most this often meanwhile. */
    shotGap: 40, back: perSec(420), joins: 2,
  },
  /** One right beside each core. fuse: from the hit to the burst. */
  fakes: { lasts: sec(9), beside: 50, most: 8, fuse: sec(0.4), bullets: 9, range: 330 },
} as const;
