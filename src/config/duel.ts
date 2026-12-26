import { TICK_RATE } from './balance';

/** Two players in one arena. Ships and bullets move as in the rest of the game, see balance.ts. */
export const DUEL = {
  health: 100,
  bulletDamage: 15,
  /** Health comes back after this long without being hit, at this much a tick. */
  healAfter: 5 * TICK_RATE,
  heal: 10 / TICK_RATE,
  /** Out of the fight for this long, then safe for a moment. */
  downTicks: 2 * TICK_RATE,
  safeTicks: TICK_RATE,
  starts: [[200, 360], [1080, 360], [640, 120], [640, 600]],
} as const;

export const ONLINE = {
  /**
   * Your own input waits this many ticks, so that it often arrives before it is needed. The farther
   * away your friend is, the longer: from this ping on, in milliseconds.
   */
  delays: [{ ping: 0, ticks: 2 }, { ping: 50, ticks: 3 }, { ping: 90, ticks: 4 }],
  /** The ping has to fall this far below a step before the delay goes back down, so it does not flicker. */
  delaySlack: 10,
  /** How far you play on without hearing from your friend before the match waits. */
  mostAhead: 30,
  /** Every frame on most screens, every second one on the fastest. */
  sendEveryMs: 12,
} as const;
