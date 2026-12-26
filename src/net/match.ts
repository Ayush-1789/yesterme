import { TICK_RATE } from '../config/balance';
import { ONLINE } from '../config/duel';
import { BTN } from '../sim/command';
import { Duel, type DuelEvent } from '../sim/duel';
import type { Packet } from './packet';

const TICK_MS = 1000 / TICK_RATE;
const CHECK_EVERY = 60;
const FIRST_DELAY = ONLINE.delays[0].ticks;
/** The delay moves by one tick at a time, this many ticks apart. */
const DELAY_EVERY = 30;
/** Without news for this long, a friend is taken to do nothing at all. */
const GUESS_TICKS = 15;

/** What a friend most likely does next: the same again. A dash or a tap happens once. */
const again = (input: number): number => input & ~BTN.dash;

/**
 * Keeps two phones in the same fight by swapping nothing but inputs. Your own ship answers at
 * once. Your friend's is guessed until their input arrives, and then everything since is played again.
 */
export class Match {
  /** The fight as you see it, partly guessed. */
  now = new Duel();
  /** The fight as far as both inputs are known. */
  private settled = new Duel();
  private readonly mine: number[] = Array(FIRST_DELAY).fill(0);
  private readonly theirs: number[] = Array(FIRST_DELAY).fill(0);
  private friendHas: number = FIRST_DELAY;
  private delayChangedAt = 0;
  private dirty = false;
  /** The state at some settled ticks. */
  private readonly checks = new Map<number, number>();
  private lastCheck = 0;
  /** The two phones worked out different fights. Should never happen. */
  differs = false;

  private heardAt = -Infinity;
  private newest = 0;
  private rounds: number[] = [];
  /** How many ticks you are ahead of your friend, smoothed. */
  private lead = 0;

  constructor(readonly id: number, readonly seat: number) {}

  get friend(): number {
    return 1 - this.seat;
  }

  /** You are too far ahead, so the match has to wait for your friend. */
  get waiting(): boolean {
    return this.now.tick - this.theirs.length >= ONLINE.mostAhead;
  }

  /** Milliseconds there and back, or null if not known yet. The middle one of the last few. */
  get ping(): number | null {
    if (!this.rounds.length) return null;
    return [...this.rounds].sort((a, b) => a - b)[this.rounds.length >> 1]!;
  }

  /** How long ago your friend was last heard from. */
  silence(time: number): number {
    return time - this.heardAt;
  }

  /** The way there has changed, so what was measured no longer counts. */
  forgetPing(): void {
    this.rounds = [];
  }

  /** Whoever is ahead plays slightly slower, and whoever is behind slightly faster. */
  get pace(): number {
    if (Math.abs(this.lead) < 0.75) return 1;
    return 1 - Math.max(-0.1, Math.min(0.1, this.lead * 0.015));
  }

  /** time: milliseconds on this phone's clock. */
  receive(p: Packet, time: number): void {
    if (p.match !== this.id) return;
    // Inputs count from any packet, however late it is.
    for (let i = this.theirs.length - p.first; i >= 0 && i < p.inputs.length; i++) {
      this.theirs.push(p.inputs[i]!);
      this.dirty = true;
    }
    this.friendHas = Math.max(this.friendHas, Math.min(p.got, this.mine.length));
    const check = this.checks.get(p.checkTick);
    if (check !== undefined && check !== p.checkHash) this.differs = true;
    if (p.sentAt <= this.newest) return;
    this.newest = p.sentAt;
    this.heardAt = time;
    if (p.echo) {
      this.rounds.push(Math.max(0, time - p.echo - p.held));
      if (this.rounds.length > 50) this.rounds.shift();
    }
    const theirTick = p.tick + (this.ping ?? 0) / 2 / TICK_MS;
    this.lead += (this.now.tick - theirTick - this.lead) * 0.1;
  }

  packet(time: number): Packet {
    const first = this.friendHas;
    return {
      match: this.id, tick: this.now.tick, got: this.theirs.length, sentAt: Math.max(1, Math.floor(time)),
      echo: this.newest, held: this.newest ? Math.max(0, Math.floor(time - this.heardAt)) : 0,
      checkTick: this.lastCheck, checkHash: this.checks.get(this.lastCheck) ?? 0,
      first, inputs: this.mine.slice(first),
    };
  }

  /**
   * Works in what has arrived. Returns what is now certain to have happened, and how far your
   * friend's ship jumped because the guess was wrong.
   */
  settle(): { events: DuelEvent[]; jumpX: number; jumpY: number } {
    const events: DuelEvent[] = [];
    if (!this.dirty) return { events, jumpX: 0, jumpY: 0 };
    this.dirty = false;
    const { settled } = this;
    const { tick } = this.now;
    while (settled.tick < tick && settled.tick < this.theirs.length) {
      settled.step(this.inputs(settled.tick));
      events.push(...settled.events);
      if (settled.tick % CHECK_EVERY === 0) this.check(settled);
    }
    const before = this.now.fighters[this.friend]!;
    const next = settled.copy();
    while (next.tick < tick) next.step(this.inputs(next.tick));
    this.now = next;
    const after = next.fighters[this.friend]!;
    return { events, jumpX: before.x - after.x, jumpY: before.y - after.y };
  }

  /** Plays one tick with your input. Not while waiting. Returns what you did in it, to be heard at once. */
  advance(input: number): DuelEvent[] {
    this.queue(input);
    this.now.step(this.inputs(this.now.tick));
    // If their input for it is here already, it can settle.
    this.dirty = true;
    return this.now.events.filter((e) => e.seat === this.seat && (e.type === 'shot' || e.type === 'dash'));
  }

  /** How many ticks your input waits right now. */
  get delay(): number {
    return this.mine.length - this.now.tick;
  }

  /** Lines up your input. Each phone picks its own delay, and the other one need not know. */
  private queue(input: number): void {
    const { delay, ping } = this;
    const wanted = (slack: number) => [...ONLINE.delays].reverse().find((d) => d.ping === 0 || (ping ?? 0) >= d.ping - slack)!.ticks;
    if (this.now.tick - this.delayChangedAt >= DELAY_EVERY && ping !== null) {
      const last = this.mine[this.mine.length - 1]!;
      // Leaving one out must not lose a press.
      if (delay > wanted(ONLINE.delaySlack) && (input & 63) === (last & 63)) {
        this.delayChangedAt = this.now.tick;
        return;
      }
      if (delay < wanted(0)) {
        this.delayChangedAt = this.now.tick;
        this.mine.push(input, again(input));
        return;
      }
    }
    this.mine.push(input);
  }

  private inputs(tick: number): number[] {
    const known = this.theirs[tick];
    const last = this.theirs[this.theirs.length - 1]!;
    const theirs = known ?? (tick - this.theirs.length < GUESS_TICKS ? again(last) : last & ~63);
    const both = [0, 0];
    both[this.seat] = this.mine[tick]!;
    both[this.friend] = theirs;
    return both;
  }

  private check(settled: Duel): void {
    this.lastCheck = settled.tick;
    this.checks.set(settled.tick, settled.hash());
    this.checks.delete(settled.tick - CHECK_EVERY * 5);
  }
}
