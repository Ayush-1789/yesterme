import { TICK_RATE } from '../config/balance';
import { NET } from '../config/online';
import { BTN, GONE, slotOf, withSlot } from '../sim/command';
import { advance, createFight } from '../sim/online';
import { isOwn, type Fight, type FightEvent, type Plan } from '../sim/online/fight';
import { MOST_INPUTS, NEVER, type Heard, type Packet, type Stream } from './packet';

const TICK_MS = 1000 / TICK_RATE;
const CHECK_EVERY = 60;
/** Without news for this long, somebody is taken to do nothing at all. */
const GUESS_TICKS = 15;
const TAPS = BTN.dash | BTN.ultimate | withSlot(0, 3);

/** What somebody most likely does next: the same again. A dash or a tap happens once. */
const again = (input: number): number => input & ~TAPS;
const isTap = (input: number): boolean => (input & (BTN.dash | BTN.ultimate)) !== 0 || slotOf(input) !== 0;

/** What is known about another player. */
interface Peer {
  heardAt: number;
  newest: number;
  rounds: number[];
  /** How many ticks you are ahead of them, smoothed. */
  lead: number;
  /** What they had, and who they had given up on, when last heard. */
  peers: Heard[] | null;
  lost: number;
}

/**
 * Keeps up to four phones in the same fight by swapping nothing but inputs. Your own ship answers at
 * once. The others are guessed until their input arrives, and then everything since is played again.
 */
export class Match {
  /** The fight as you see it, partly guessed. */
  now: Fight;
  /** The fight as far as all inputs are known. */
  private settled: Fight;
  private readonly inputs: number[][];
  private readonly peers: Peer[];
  private dirty = false;
  /** How long your own input waits, in ticks. */
  private delay: number = NET.delay;
  /** Players this phone has given up on, and the tick from which everyone agrees they are gone. */
  private readonly lost: boolean[];
  private readonly ends: (number | null)[];
  /** The others have given up on you. */
  out = false;
  /** The state at some settled ticks. */
  private readonly checks = new Map<number, number>();
  private lastCheck = 0;
  /** The phones worked out different fights. Should never happen. */
  differs = false;

  constructor(readonly id: number, readonly seat: number, private readonly plan: Plan, time = 0) {
    this.now = createFight(plan);
    this.settled = createFight(plan);
    const all = plan.sides;
    this.inputs = all.map(() => Array<number>(NET.delay).fill(0));
    this.peers = all.map(() => ({ heardAt: time, newest: 0, rounds: [], lead: 0, peers: null, lost: 0 }));
    this.lost = all.map(() => false);
    this.ends = all.map(() => null);
  }

  /** The other people who are still here. */
  get others(): number[] {
    return this.peers.flatMap((_, seat) => (seat === this.seat || this.lost[seat] || this.plan.bots[seat] ? [] : [seat]));
  }

  /** Whoever keeps the match from going on, longest first. */
  get missing(): number[] {
    return this.peers.flatMap((_, seat) => (seat !== this.seat && !this.plan.bots[seat] && this.ends[seat] === null && this.now.tick - this.inputs[seat]!.length >= NET.mostAhead ? [seat] : []))
      .sort((a, b) => this.peers[a]!.heardAt - this.peers[b]!.heardAt);
  }

  /** You are too far ahead, so the match has to wait for somebody. */
  get waiting(): boolean {
    return this.missing.length > 0;
  }

  /** The match is over, and nothing that arrives can change that. */
  get over(): boolean {
    return this.settled.phase === 'over';
  }

  /** Milliseconds there and back to the farthest player, or null if not known yet. */
  get ping(): number | null {
    const pings = this.others.map((seat) => this.pingTo(seat)).filter((p) => p !== null);
    return pings.length ? Math.max(...pings) : null;
  }

  /** The middle one of the last few. */
  private pingTo(seat: number): number | null {
    const { rounds } = this.peers[seat]!;
    return rounds.length ? [...rounds].sort((a, b) => a - b)[rounds.length >> 1]! : null;
  }

  /** How long ago somebody was last heard from. */
  silence(seat: number, time: number): number {
    return time - this.peers[seat]!.heardAt;
  }

  /** The way there has changed, so what was measured no longer counts. */
  forgetPing(): void {
    for (const p of this.peers) p.rounds = [];
  }

  /** Whoever is ahead plays slightly slower, and whoever is behind slightly faster. */
  get pace(): number {
    const { others } = this;
    if (!others.length) return 1;
    const lead = others.reduce((sum, seat) => sum + this.peers[seat]!.lead, 0) / others.length;
    if (Math.abs(lead) < 0.75) return 1;
    return 1 - Math.max(-0.1, Math.min(0.1, lead * 0.015));
  }

  /** time: milliseconds on this phone's clock. */
  receive(p: Packet, time: number): void {
    const peer = this.peers[p.from];
    // Whoever was given up on cannot come back into the same match.
    if (p.match !== this.id || !peer || p.from === this.seat || p.peers.length !== this.peers.length || this.lost[p.from]) return;
    // Inputs count from any packet, however late it is.
    for (const s of p.streams) this.take(s, p.from);
    const check = this.checks.get(p.checkTick);
    if (check !== undefined && check !== p.checkHash) this.differs = true;
    if (p.sentAt > peer.newest) this.hear(peer, p, time);
    this.agree();
  }

  private take({ seat, first, inputs }: Stream, from: number): void {
    if (seat !== from && !(this.lost[seat] && this.ends[seat] === null)) return;
    const known = this.inputs[seat]!;
    for (let i = known.length - first; i >= 0 && i < inputs.length; i++) {
      known.push(inputs[i]!);
      this.dirty = true;
    }
  }

  private hear(peer: Peer, p: Packet, time: number): void {
    peer.newest = p.sentAt;
    peer.heardAt = time;
    peer.peers = p.peers;
    peer.lost = p.lost;
    const { echo, held } = p.peers[this.seat]!;
    if (held !== NEVER) {
      peer.rounds.push(Math.max(0, ((Math.floor(time) - echo) & 0xffff) - held));
      if (peer.rounds.length > 25) peer.rounds.shift();
    }
    const theirTick = p.tick + (this.pingTo(p.from) ?? 0) / 2 / TICK_MS;
    peer.lead += (this.now.tick - theirTick - peer.lead) * 0.1;
    this.peers.forEach((_, seat) => {
      if (!(p.lost & (1 << seat))) return;
      if (seat === this.seat) this.out = true;
      else this.lose(seat);
    });
  }

  // Players who leave

  /** Goes on without somebody, as soon as everyone else has done the same. */
  lose(seat: number): void {
    if (this.lost[seat]) return;
    this.lost[seat] = true;
    this.agree();
  }

  /**
   * Nobody accepts anything new from a lost player. So once all have given up on them, the longest
   * list of their inputs is all there will ever be. Everyone gets the rest of it, and they are gone from there on.
   */
  private agree(): void {
    this.lost.forEach((lost, seat) => {
      if (!lost || this.ends[seat] !== null) return;
      const others = this.others.map((o) => this.peers[o]!);
      if (!others.every((o) => o.lost & (1 << seat))) return;
      const all = Math.max(this.inputs[seat]!.length, ...others.map((o) => o.peers![seat]!.got));
      if (this.inputs[seat]!.length < all) return;
      this.ends[seat] = all;
      this.dirty = true;
    });
  }

  packet(time: number): Packet {
    const others = this.others.map((seat) => this.peers[seat]!);
    const streams: Stream[] = [];
    this.inputs.forEach((known, seat) => {
      if (seat !== this.seat && !this.lost[seat]) return;
      const first = others.length ? Math.min(...others.map((o) => o.peers?.[seat]!.got ?? 0)) : known.length;
      if (first < known.length || seat === this.seat) streams.push({ seat, first, inputs: known.slice(first, first + MOST_INPUTS) });
    });
    return {
      match: this.id, from: this.seat, tick: this.now.tick, sentAt: Math.max(1, Math.floor(time)),
      checkTick: this.lastCheck, checkHash: this.checks.get(this.lastCheck) ?? 0,
      lost: this.lost.reduce((mask, lost, seat) => (lost ? mask | (1 << seat) : mask), 0),
      peers: this.peers.map((p, seat) => ({
        got: this.inputs[seat]!.length, echo: p.newest & 0xffff,
        held: p.newest ? Math.min(NEVER - 1, Math.max(0, Math.floor(time - p.heardAt))) : NEVER,
      })),
      streams,
    };
  }

  /**
   * Works in what has arrived. Returns what is now certain to have happened, and how far each
   * ship jumped because a guess was wrong.
   */
  settle(): { events: FightEvent[]; jumps: { x: number; y: number }[] } {
    const events: FightEvent[] = [];
    if (!this.dirty) return { events, jumps: [] };
    this.dirty = false;
    const { settled } = this;
    const { tick } = this.now;
    const known = Math.min(tick, ...this.inputs.map((list, seat) => (this.ends[seat] === null && !this.plan.bots[seat] ? list.length : tick)));
    while (settled.tick < known) {
      advance(settled, this.commands(settled.tick));
      events.push(...settled.events);
      if (settled.tick % CHECK_EVERY === 0) this.check(settled);
    }
    const before = this.now.ships;
    const next = settled.copy();
    while (next.tick < tick) advance(next, this.commands(next.tick));
    this.now = next;
    return { events, jumps: next.ships.map((s, i) => ({ x: before[i]!.x - s.x, y: before[i]!.y - s.y })) };
  }

  /** Plays one tick with your input. Not while waiting. Returns what you did in it, to be heard at once. */
  advance(input: number): FightEvent[] {
    this.choosePace();
    const own = this.inputs[this.seat]!;
    const want = this.now.tick + 1 + this.delay;
    // When the delay gets shorter, one input is left out. Never one that matters.
    if (own.length < want || isTap(input)) own.push(input);
    while (own.length < want) own.push(again(input));
    advance(this.now, this.commands(this.now.tick));
    // If the others' input for it is here already, it can settle.
    this.dirty = true;
    return this.now.events.filter((e) => isOwn(e, this.seat));
  }

  private choosePace(): void {
    const { ping } = this;
    const { far } = NET;
    if (this.others.length < 2 || ping === null) return;
    if (ping >= far.ping) this.delay = far.delay;
    else if (ping < far.near) this.delay = NET.delay;
  }

  private commands(tick: number): number[] {
    return this.inputs.map((known, seat) => {
      if (this.plan.bots[seat]) return 0;
      const end = this.ends[seat] ?? null;
      if (end !== null && tick >= end) return GONE;
      if (tick < known.length) return known[tick]!;
      const last = known[known.length - 1]!;
      return tick - known.length < GUESS_TICKS ? again(last) : last & (1023 << 6);
    });
  }

  private check(settled: Fight): void {
    this.lastCheck = settled.tick;
    this.checks.set(settled.tick, settled.hash());
    this.checks.delete(settled.tick - CHECK_EVERY * 5);
  }
}
