import { ARENA } from '../../config/balance';
import { FIGHTER, HEIST as RULES, PAST, PHASES } from '../../config/online';
import { BTN, commandAim } from '../command';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, touching } from '../math';
import { Fight, type Body, type Plan, type Ship } from './fight';
import { createPlace } from './places';
import { Past } from './plain';

export interface Core {
  x: number;
  y: number;
  /** Where it grew, or -1 if somebody dropped it. */
  node: number;
  left: number;
}

/** Somebody who can carry cores: a player or one of their past selves. */
interface Carrier {
  seat: number;
  side: number;
  x: number;
  y: number;
  radius: number;
  load: number;
  work: number;
}

/** Fill your vault or raid theirs. Your past selves come back every round and do their job again. */
export class Heist extends Fight {
  vaults = [0, 0];
  cores: Core[] = [];
  /** Ticks until each place has a core again. */
  nodes: number[] = RULES.nodes.map(() => 0);
  overtime = false;
  /** wait: ticks until it is there. seat: who carries it, or -1. */
  gold = { x: 0, y: 0, wait: 0, seat: -1, banked: false };
  /** Every finished round of every player. */
  private pasts: { seat: number; past: Past }[] = [];
  /** This round so far, for each player. */
  private diary: number[][] = [];
  private clock = 0;

  constructor(plan: Plan) {
    super(plan);
    this.setUp();
  }

  static vault(side: number): { x: number; y: number } {
    return { x: side ? ARENA.w - RULES.vault.x : RULES.vault.x, y: RULES.vault.y };
  }

  protected setUp(): void {
    this.clear();
    this.clock = 0;
    this.cores = [];
    this.scene = createPlace(this.plan.arena);
    this.gold = { x: RULES.gold.x, y: RULES.gold.y, wait: RULES.gold.from, seat: -1, banked: false };
    this.nodes = RULES.nodes.map(() => 0);
    for (const s of this.ships) this.goHome(s);
    this.diary = this.ships.map(() => []);
    this.bodies = [];
    for (const { seat, past } of this.pasts) {
      const { x, y, aim } = past.at(0)!;
      this.body('crew', { x, y, aim, seat, side: this.ships[seat]!.side, radius: PAST.radius, health: PAST.health, past });
    }
    this.grow();
  }

  private goHome(s: Ship): void {
    const mates = this.ships.filter((o) => o.side === s.side && !o.gone);
    const { x, y } = Heist.vault(s.side);
    const spread = mates.length > 1 ? (mates.indexOf(s) * 2 - 1) * 90 : 0;
    this.place(s, x, y + spread);
    s.aim = s.side ? AIM_STEPS / 2 : 0;
  }

  protected goOn(): void {
    if (this.round >= RULES.rounds || this.overtime) {
      const [a, b] = this.vaults as [number, number];
      this.finish(a === b ? [] : [a > b ? 0 : 1]);
      return;
    }
    this.round++;
    this.offer(this.ships.map((s) => s.seat));
  }

  /** Ticks left of the round. */
  get time(): number {
    return (this.overtime ? RULES.overtime : RULES.roundTicks) - this.clock;
  }

  protected play(commands: readonly number[]): void {
    this.clock++;
    this.grow();
    if (this.gold.wait > 0 && --this.gold.wait === RULES.gold.warn) this.say('warn', -1, this.gold.x, this.gold.y);
    for (const s of this.ships) {
      if (s.gone) continue;
      const cmd = commands[s.seat]!;
      if (!s.in) {
        s.aim = commandAim(cmd);
        if (--s.work <= 0) {
          this.goHome(s);
          this.say('back', s.seat, s.x, s.y);
        }
      } else {
        this.steer(s, s.gold ? cmd & ~BTN.dash : cmd, 1 - s.load * RULES.weight - (s.gold ? RULES.gold.weight : 0));
        this.haul(s, RULES.carry);
        this.lift(s);
      }
      const marks = (cmd & BTN.fire ? Past.FIRE : 0) | (s.in ? 0 : Past.AWAY);
      if (!this.overtime) this.diary[s.seat]!.push(s.x, s.y, s.aim, marks);
    }
    for (const b of this.bodies) if (b.kind === 'crew') this.repeat(b);
    this.fly();
    this.tickMines();
    this.cores = this.cores.filter((c) => c.node >= 0 || --c.left > 0);
    const [a, b] = this.vaults as [number, number];
    if (this.time <= 0 || (this.overtime && a !== b)) this.endRound();
  }

  private endRound(): void {
    if (this.round >= RULES.rounds && !this.overtime && this.vaults[0] === this.vaults[1]) {
      this.overtime = true;
      this.clock = 0;
      this.say('half', -1, ARENA.w / 2, ARENA.h / 2);
      return;
    }
    this.diary.forEach((d, seat) => {
      if (d.length && !this.ships[seat]!.gone) this.pasts.push({ seat, past: new Past(d, [...this.ships[seat]!.picks]) });
    });
    this.diary = this.ships.map(() => []);
    this.clear();
    this.phase = 'rest';
    this.left = PHASES.rest;
    this.say('won', -1, ARENA.w / 2, ARENA.h / 2);
  }

  /** A past self flies where you flew. Rivals nearby it shoots at, wherever you aimed back then. */
  private repeat(b: Body): void {
    // In overtime you are on your own.
    const then = this.overtime ? null : b.past!.at(this.clock - 1);
    b.solid = !!then && !then.away;
    if (!b.solid) {
      if (b.load) this.drop(b);
      return;
    }
    b.x = then!.x;
    b.y = then!.y;
    b.aim = then!.aim;
    if (b.cooldown > 0) b.cooldown--;
    if (then!.fires) {
      const rival = this.nearestRival(b);
      if (rival) b.aim = aimAlong(rival.x - b.x, rival.y - b.y);
      if (b.cooldown === 0) {
        b.cooldown = FIGHTER.cooldown * 1.5;
        this.fire({ side: b.side, seat: b.seat, x: b.x, y: b.y, aim: b.aim, picks: b.past!.picks }, PAST.bulletSpeed, true);
        this.say('shot', -1, b.x, b.y);
      }
    }
    this.haul(b, RULES.crewCarry);
  }

  private nearestRival(b: Body): { x: number; y: number } | null {
    let nearest = RULES.crewSight * RULES.crewSight;
    let found: { x: number; y: number } | null = null;
    for (const o of [...this.ships.filter((s) => s.in && !s.cloak), ...this.bodies.filter((c) => c.solid)]) {
      const d = o.side === b.side ? Infinity : dist2(b.x, b.y, o.x, o.y);
      if (d < nearest) [found, nearest] = [o, d];
    }
    return found;
  }

  // Cores

  private grow(): void {
    RULES.nodes.forEach(([x, y], node) => {
      if (this.nodes[node]! < 0 || --this.nodes[node]! >= 0) return;
      this.cores.push({ x, y, node, left: 0 });
    });
  }

  private haul(c: Carrier, most: number): void {
    const inside = (side: number) => {
      const { x, y } = Heist.vault(side);
      return touching(c.x, c.y, 0, x, y, RULES.vault.radius);
    };
    if (c.load < most) {
      const i = this.cores.findIndex((o) => touching(c.x, c.y, c.radius, o.x, o.y, RULES.grab - c.radius));
      if (i >= 0) {
        const [core] = this.cores.splice(i, 1);
        if (core!.node >= 0) this.nodes[core!.node] = RULES.refill;
        c.load++;
        this.say('core', c.seat, c.x, c.y);
      }
    }
    if (c.load && inside(c.side)) {
      this.vaults[c.side]! += c.load;
      c.load = 0;
      this.say('bank', c.seat, c.x, c.y);
    }
    const theirs = 1 - c.side;
    if (c.load >= most || !this.vaults[theirs] || !inside(theirs)) c.work = 0;
    else if (++c.work >= RULES.raid) {
      c.work = 0;
      c.load++;
      this.vaults[theirs]!--;
      this.say('steal', c.seat, c.x, c.y);
    }
  }

  /** Takes the golden core, or brings it home. */
  private lift(s: Ship): void {
    const { gold } = this;
    if (gold.seat === s.seat) {
      gold.x = s.x;
      gold.y = s.y;
      const { x, y } = Heist.vault(s.side);
      if (!touching(s.x, s.y, 0, x, y, RULES.vault.radius)) return;
      Object.assign(gold, { seat: -1, banked: true });
      s.gold = false;
      this.vaults[s.side]! += RULES.gold.worth;
      this.say('bank', s.seat, s.x, s.y);
    } else if (gold.seat < 0 && gold.wait === 0 && !gold.banked && touching(s.x, s.y, 0, gold.x, gold.y, RULES.gold.grab)) {
      gold.seat = s.seat;
      s.gold = true;
      this.say('gold', s.seat, s.x, s.y);
    }
  }

  /** The golden one stays where it falls. */
  private letGo(s: Ship): void {
    this.drop(s);
    if (!s.gold) return;
    s.gold = false;
    this.gold.seat = -1;
  }

  private drop(c: Carrier): void {
    for (let i = 0; i < c.load; i++) {
      const aim = Math.floor(this.random() * AIM_STEPS);
      this.cores.push({
        x: clamp(c.x + cosAim(aim) * 34, 20, ARENA.w - 20), y: clamp(c.y + sinAim(aim) * 34, 20, ARENA.h - 20), node: -1, left: RULES.loose,
      });
    }
    c.load = 0;
  }

  protected fell(s: Ship): void {
    this.letGo(s);
    s.work = RULES.down;
  }

  protected override broke(b: Body): void {
    this.drop(b);
    super.broke(b, -1);
  }

  protected leaves(s: Ship): void {
    if (s.in) this.letGo(s);
    s.in = false;
    const here = new Set(this.ships.filter((o) => !o.gone).map((o) => o.side));
    if (here.size < 2) this.finish([...here]);
  }
}
