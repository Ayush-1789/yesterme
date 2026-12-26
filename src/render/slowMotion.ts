/**
 * Moments when time nearly stops, then picks up again: you lose a heart, a boss dies, a ghost
 * breaks. It only changes how fast ticks are played, never what happens in them, so replays and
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

export type Moment = 'hurt' | 'boss' | 'kill';
const MOMENTS: Readonly<Record<Moment, { speed: number; hold: number; recover: number }>> = {
  hurt: SLOW_MOTION,
  boss: { speed: 0.14, hold: 1.1, recover: 0.6 },
  /** Only just long enough to feel. */
  kill: { speed: 0.12, hold: 0.035, recover: 0.05 },
};
/** Real seconds between two ghosts that stop time, so that a chain of them does not stutter. */
const KILL_REST = 0.35;

export class SlowMotion {
  private since = Infinity;
  private moment: Moment = 'hurt';

  start(moment: Moment = 'hurt'): void {
    if (moment === 'kill' && (this.active || this.since < KILL_REST)) return;
    // Losing a heart matters more than anything but the end of a boss.
    if (this.active && this.moment === 'boss') return;
    this.moment = moment;
    this.since = 0;
  }

  stop(): void {
    this.since = Infinity;
  }

  get active(): boolean {
    const { hold, recover } = MOMENTS[this.moment];
    return this.since < hold + recover;
  }

  /** What time is slow for right now. */
  get now(): Moment | null {
    return this.active ? this.moment : null;
  }

  /** Takes real seconds and gives back game seconds. */
  pass(seconds: number): number {
    const { speed, hold, recover } = MOMENTS[this.moment];
    if (!this.active) {
      this.since += seconds;
      return seconds;
    }
    const back = Math.min(1, Math.max(0, (this.since - hold) / recover));
    this.since += seconds;
    return seconds * (speed + (1 - speed) * back * back);
  }
}
