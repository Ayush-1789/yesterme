import { TICK_RATE } from './balance';

const sec = (s: number) => Math.round(s * TICK_RATE);

/** Something that happens in the middle of a round, without being asked for. */
export type SurpriseId = 'meteors' | 'rush' | 'bounty';

export interface SurpriseInfo {
  id: SurpriseId;
  /** What to shout when it starts. */
  help: string;
  color: number;
}

export const SURPRISES: Readonly<Record<SurpriseId, SurpriseInfo>> = {
  meteors: { id: 'meteors', help: 'Meteor shower! They crush ghosts too', color: 0xff7a2f },
  rush: { id: 'rush', help: 'Core rush! Smash them before they burst', color: 0xffe27a },
  bounty: { id: 'bounty', help: 'Bounty! Break the marked one before it blows', color: 0xff5fd2 },
};
export const SURPRISE_IDS = Object.keys(SURPRISES) as SurpriseId[];

/** Distances are pixels, times are ticks. */
export const SURPRISE = {
  /** In a round with a clock there is at most one, this likely, and this long after the start. */
  chance: 0.8, first: [sec(6), sec(12)],
  /** Without a clock they keep coming, this far apart. */
  again: [sec(24), sec(38)],
  meteors: { lasts: sec(6), every: 20, fuse: sec(1.1), radius: 76, damage: 6, atYou: 3 },
  /** Cores that do not fight back until their time is up. */
  rush: { cores: 8, hp: 2, lasts: sec(7), blinks: sec(1.8), bullets: 5, range: 300, fromYou: 150, wallMargin: 60 },
  /** worth: cores on top of what a kill counts for. */
  bounty: { lasts: sec(9), blinks: sec(2), worth: 4, bullets: 16, range: 460 },
} as const;
