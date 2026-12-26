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
  /** Your own input waits this many ticks, so that it often arrives before it is needed. */
  delay: 2,
  /** How far you play on without hearing from your friend before the match waits. */
  mostAhead: 30,
  sendEveryMs: 30,
} as const;
