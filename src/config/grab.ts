import { TICK_RATE } from './balance';

const sec = (s: number) => Math.round(s * TICK_RATE);

/** Catching bullets shot at you and throwing them back. Distances are pixels, times are ticks. */
export const GRAB = {
  /** How far you reach, and for how long. */
  radius: 78, open: sec(0.22),
  /** You can hold on to so many, for so long. Then they go by themselves. */
  most: 4, hold: sec(2.5),
  /** Until you can grab again: after a throw, and after catching nothing. */
  rest: sec(1.4), miss: sec(1.4),
  /** One that you throw does as much as this many plain shots, but at least enough to break a ghost. */
  shots: 3, damage: 6, bullet: 11, range: 760, pace: 1.25, spread: 24,
  /** When a ghost repeats a throw of yours. */
  hostile: { radius: 7, range: 620, pace: 1.15 },
} as const;

/** A ghost you break with a bullet you caught spends the next round on your side. */
export const FRIEND = {
  /** At most so many at once. A boss keeps at least this many ghosts of its own. */
  most: 2, bossKeeps: 2,
  every: 18, range: 420,
} as const;
