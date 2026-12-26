import { ARENA, PLAYER } from '../../config/balance';
import { FIGHTER, PHASES, POSSESSION as RULES } from '../../config/online';
import { BTN, commandAim } from '../command';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, touching, turnAim } from '../math';
import { createPlace } from './places';
import { Fight, direction, towards, type Beam, type Body, type Plan, type Ship } from './fight';

export interface Soul {
  state: 'alive' | 'ghost' | 'out';
  /** Being a ghost works once a round. */
  used: boolean;
  /** Ticks until this ghost can take something over. */
  wait: number;
  /** The body it is in, or -1, and how much longer. */
  holds: number;
  left: number;
  wins: number;
}

const NEUTRAL = -1;
const STARTS = [[160, 130], [1120, 590], [1120, 130], [160, 590]] as const;

/** Last ship alive wins. The first death makes you a ghost, and a kill as a ghost brings you back. */
export class Possession extends Fight {
  souls: Soul[];
  /** Ticks into the round. */
  clock = 0;
  /** Who won each round so far. -1: nobody. */
  results: number[] = [];

  constructor(plan: Plan) {
    super(plan);
    this.souls = plan.sides.map(() => ({ state: 'alive', used: false, wait: 0, holds: -1, left: 0, wins: 0 }));
    for (const s of this.ships) s.most = RULES.health;
    this.setUp();
  }

  /** What is left of the arena: the distance from its middle to each edge. */
  get edge(): { x: number; y: number } {
    const { from, until } = RULES.edge;
    const share = 1 - clamp((this.clock - from) / (until - from), 0, 1);
    return { x: (ARENA.w / 2) * share, y: (ARENA.h / 2) * share };
  }

  protected setUp(): void {
    this.clear();
    this.clock = 0;
    this.bodies = [];
    this.scene = createPlace(this.plan.arena);
    const turn = (this.round - 1) % STARTS.length;
    for (const s of this.ships) {
      const [x, y] = STARTS[(s.seat + turn) % STARTS.length]!;
      this.place(s, x, y);
      s.aim = x < ARENA.w / 2 ? 0 : AIM_STEPS / 2;
      Object.assign(this.souls[s.seat]!, { state: s.gone ? 'out' : 'alive', used: false, wait: 0, holds: -1, left: 0 });
    }
    for (const kind of ['chaser', 'sniper', 'mine', 'laser'] as const) {
      for (let i = 0; i < RULES[kind].count; i++) {
        const b = this.body(kind, { x: 0, y: 0, radius: RULES[kind].radius, solid: false, work: i });
        this.settleDown(b);
      }
    }
  }

  protected goOn(): void {
    const best = Math.max(...this.souls.map((s) => s.wins));
    if (best >= RULES.wins || this.round >= RULES.mostRounds) {
      this.finish(this.souls.flatMap((s, seat) => (s.wins === best && best > 0 ? [seat] : [])));
      return;
    }
    this.round++;
    this.offer(this.ships.map((s) => s.seat));
  }

  protected play(commands: readonly number[]): void {
    this.clock++;
    this.ships.forEach((s, seat) => {
      if (s.gone) return;
      if (this.souls[seat]!.state === 'alive') this.steer(s, commands[seat]!);
      else if (this.souls[seat]!.state === 'ghost') this.haunt(s, this.souls[seat]!, commands[seat]!);
    });
    for (const b of this.bodies) this.live(b);
    this.fly();
    this.tickMines();
    this.tickBeams((beam) => this.sweep(beam, commands));
    this.burn();
    this.check();
  }

  /** What this ghost would take over now, if it is allowed to. */
  within(seat: number): Body | null {
    const s = this.ships[seat]!;
    let best: Body | null = null;
    let nearest = RULES.reach * RULES.reach;
    for (const b of this.bodies) {
      if (b.seat >= 0 || b.wait > 0) continue;
      const d = dist2(s.x, s.y, b.x, b.y);
      if (d < nearest) [best, nearest] = [b, d];
    }
    return best;
  }

  protected fell(s: Ship, by: number): void {
    const soul = this.souls[s.seat]!;
    soul.state = soul.used ? 'out' : 'ghost';
    soul.used = true;
    soul.wait = RULES.wait;
    // A last push into the edge still counts.
    const killer = by >= 0 ? by : s.hurtAgo < RULES.credit ? s.hurtBy : -1;
    if (killer >= 0 && killer !== s.seat && this.souls[killer]!.state === 'ghost') this.comeBack(killer);
  }

  protected leaves(s: Ship): void {
    this.letGo(this.souls[s.seat]!, true);
    s.in = false;
    this.souls[s.seat]!.state = 'out';
    const here = this.ships.filter((o) => !o.gone);
    if (here.length < 2) this.finish(here.map((o) => o.side));
    else if (this.phase === 'play') this.check();
  }

  private check(): void {
    const alive = this.ships.filter((s) => this.souls[s.seat]!.state === 'alive');
    if (alive.length > 1 || this.phase !== 'play') return;
    const winner = alive[0]?.seat ?? -1;
    if (winner >= 0) this.souls[winner]!.wins++;
    this.results.push(winner);
    this.clear();
    this.phase = 'rest';
    this.left = PHASES.rest;
    this.say('won', winner, ARENA.w / 2, ARENA.h / 2);
  }

  private comeBack(seat: number): void {
    const s = this.ships[seat]!;
    const soul = this.souls[seat]!;
    this.letGo(soul, true);
    soul.state = 'alive';
    const { x, y } = this.edge;
    this.place(s, clamp(s.x, ARENA.w / 2 - x, ARENA.w / 2 + x), clamp(s.y, ARENA.h / 2 - y, ARENA.h / 2 + y), s.most * RULES.back);
    this.say('back', seat, s.x, s.y);
  }

  // Ghosts

  private haunt(s: Ship, soul: Soul, cmd: number): void {
    s.aim = commandAim(cmd);
    const body = this.bodies.find((b) => b.id === soul.holds);
    if (body) {
      this.drive(body, cmd);
      s.x = body.x;
      s.y = body.y;
      if (--soul.left <= 0) this.letGo(soul, true);
      return;
    }
    const [mx, my] = direction(cmd);
    s.x = clamp(s.x + mx * PLAYER.speed * RULES.ghostSpeed, s.radius, ARENA.w - s.radius);
    s.y = clamp(s.y + my * PLAYER.speed * RULES.ghostSpeed, s.radius, ARENA.h - s.radius);
    if (soul.wait > 0) {
      soul.wait--;
      return;
    }
    const found = cmd & (BTN.fire | BTN.dash) ? this.within(s.seat) : null;
    if (found) this.enter(s, soul, found);
  }

  private enter(s: Ship, soul: Soul, b: Body): void {
    b.seat = b.side = s.seat;
    this.say('enter', s.seat, b.x, b.y);
    if (b.kind === 'mine') {
      const { fuse, blast, hit } = RULES.mine;
      this.mines.push({ side: s.side, seat: s.seat, x: b.x, y: b.y, arm: 0, life: fuse, fuse, trigger: 0, blast, hit, hidden: false });
      this.say('warn', s.seat, b.x, b.y);
      this.leave(b);
      soul.wait = RULES.wait;
      return;
    }
    soul.holds = b.id;
    if (b.kind === 'laser') {
      const { warn, sweep, hit } = RULES.laser;
      b.aim = aimAlong(ARENA.w / 2 - b.x || 1, ARENA.h / 2 - b.y || 1);
      this.beams.push({ side: s.side, seat: s.seat, x: b.x, y: b.y, aim: b.aim, warn, left: sweep, hit });
      this.say('warn', s.seat, b.x, b.y);
      soul.left = warn + sweep;
      return;
    }
    b.health = b.most = RULES[b.kind as 'chaser' | 'sniper'].health;
    b.solid = true;
    b.act = b.still = 0;
    // Time for the others to see it wake up.
    b.cooldown = RULES.sniper.warn;
    soul.left = RULES.hold;
  }

  /** Out of whatever it was in. */
  private letGo(soul: Soul, breaks: boolean): void {
    const body = this.bodies.find((b) => b.id === soul.holds);
    if (!body) return;
    this.beams = this.beams.filter((b) => b.seat !== body.seat);
    soul.holds = -1;
    soul.wait = RULES.wait;
    if (breaks) this.leave(body);
  }

  /** Gone for a while. Then it is back somewhere else, asleep. */
  private leave(b: Body): void {
    b.seat = b.side = NEUTRAL;
    b.solid = false;
    b.wait = RULES.returns;
  }

  protected override broke(b: Body): void {
    this.letGo(this.souls[b.seat]!, true);
  }

  private drive(b: Body, cmd: number): void {
    if (b.still > 0) {
      b.still--;
      return;
    }
    const [mx, my] = direction(cmd);
    if (b.cooldown > 0) b.cooldown--;
    if (b.kind === 'chaser') {
      const { speed, lunge, lungeTicks, rest, hit, again } = RULES.chaser;
      if (b.act > 0) {
        b.act--;
        this.shift(b, cosAim(b.aim) * lunge, sinAim(b.aim) * lunge);
      } else {
        b.aim = commandAim(cmd);
        this.shift(b, mx * speed, my * speed);
        if (cmd & (BTN.fire | BTN.dash) && b.cooldown === 0) {
          b.act = lungeTicks;
          b.cooldown = rest;
          this.say('ring', b.seat, b.x, b.y);
        }
      }
      for (const s of this.ships) {
        if (s.in && s.side !== b.side && s.sore === 0 && touching(b.x, b.y, b.radius, s.x, s.y, s.radius)
          && this.hurt(s, hit, b.seat)) s.sore = again;
      }
    } else if (b.kind === 'sniper') {
      const { speed, warn, rest, hit, pace, range, radiusShot } = RULES.sniper;
      if (b.act > 0) {
        if (--b.act > 0) return;
        b.cooldown = rest;
        this.launch({ side: b.side, seat: b.seat, x: b.x, y: b.y, aim: b.aim, speed: pace, left: range, damage: hit, radius: radiusShot, ball: true });
        this.say('stun', b.seat, b.x, b.y);
        return;
      }
      b.aim = commandAim(cmd);
      this.shift(b, mx * speed, my * speed);
      if (cmd & BTN.fire && b.cooldown === 0) {
        b.act = warn;
        this.say('warn', b.seat, b.x, b.y);
      }
    }
  }

  private shift(b: Body, x: number, y: number): void {
    b.x = clamp(b.x + x, b.radius, ARENA.w - b.radius);
    b.y = clamp(b.y + y, b.radius, ARENA.h - b.radius);
  }

  private sweep(beam: Beam, commands: readonly number[]): void {
    if (beam.warn === 0) beam.aim = turnAim(beam.aim, commandAim(commands[beam.seat]!), RULES.laser.turn);
    const body = this.bodies.find((b) => b.id === this.souls[beam.seat]!.holds);
    if (body) [beam.x, beam.y, body.aim] = [body.x, body.y, beam.aim];
  }

  /** The ones nobody is in: back after a while, and never outside the edge. */
  private live(b: Body): void {
    if (b.wait > 0 && --b.wait === 0) this.settleDown(b);
    const { x, y } = this.edge;
    if (b.kind === 'laser') this.onEdge(b);
    else if (b.seat < 0) towards(b, clamp(b.x, ARENA.w / 2 - x, ARENA.w / 2 + x), clamp(b.y, ARENA.h / 2 - y, ARENA.h / 2 + y), 2);
  }

  /** Lasers sit in the middle of each edge and move in with it. */
  private onEdge(b: Body): void {
    const { x, y } = this.edge;
    const [sx, sy] = [[-1, 0], [1, 0], [0, -1], [0, 1]][b.work]!;
    b.x = clamp(ARENA.w / 2 + sx! * x, b.radius, ARENA.w - b.radius);
    b.y = clamp(ARENA.h / 2 + sy! * y, b.radius, ARENA.h - b.radius);
  }

  private settleDown(b: Body): void {
    if (b.kind === 'laser') this.onEdge(b);
    else {
      const { x, y } = this.edge;
      b.x = ARENA.w / 2 + (this.random() * 2 - 1) * Math.max(0, x - 60) * 0.9;
      b.y = ARENA.h / 2 + (this.random() * 2 - 1) * Math.max(0, y - 60) * 0.9;
      b.aim = Math.floor(this.random() * AIM_STEPS);
    }
    b.fromX = b.x;
    b.fromY = b.y;
  }

  private burn(): void {
    const { x, y } = this.edge;
    for (const s of this.ships) {
      if (!s.in || (Math.abs(s.x - ARENA.w / 2) <= x && Math.abs(s.y - ARENA.h / 2) <= y)) continue;
      s.unhurt = Math.min(s.unhurt, FIGHTER.healAfter - 60);
      s.health -= RULES.edge.burn;
      if (s.health > 0) continue;
      s.health = 0;
      s.in = false;
      this.say('down', s.seat, s.x, s.y);
      this.fell(s, -1);
    }
  }
}
