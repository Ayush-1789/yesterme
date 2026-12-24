/**
 * The moment after you lose a heart: time nearly stops, then picks up again. It only
 * changes how fast ticks are played, never what happens in them, so replays and
 * challenges are the same with or without it.
 */
export const SLOW_MOTION = {
  speed: 0.25,
  /** Real seconds at that speed, then real seconds to get back to normal. */
  hold: 0.35,
  recover: 0.45,
  /** When the lost heart ends the round, this long passes before the menu. */
  ending: 0.95,
} as const;

export class SlowMotion {
  private since = Infinity;

  start(): void {
    this.since = 0;
  }

  stop(): void {
    this.since = Infinity;
  }

  get active(): boolean {
    return this.since < SLOW_MOTION.hold + SLOW_MOTION.recover;
  }

  /** Takes real seconds and gives back game seconds. */
  pass(seconds: number): number {
    if (!this.active) return seconds;
    const { speed, hold, recover } = SLOW_MOTION;
    const back = Math.min(1, Math.max(0, (this.since - hold) / recover));
    this.since += seconds;
    return seconds * (speed + (1 - speed) * back * back);
  }
}
