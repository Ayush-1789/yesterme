import { ARENA, BULLET, CORE, PLAYER } from '../config/balance';
import { ARENA_RULES, type ArenaId } from '../config/arenas';
import { OWNER } from '../config/enemies';
import type { Bullet, Game, Ghost, Player } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, root, sinAim, touching } from './math';
import { Place } from './twist';

type Spot = { x: number; y: number };

const flown = (game: Game): Ghost[] => game.ghosts.filter((g) => g.alive && g.role === 'npc');

export interface Bumper {
  x: number;
  y: number;
  radius: number;
  hits: number;
  /** Ticks until it bursts, or 0. */
  fuse: number;
  /** Ticks until it takes hits again. */
  rest: number;
  /** Tick of the last hit, for drawing. */
  hitAt: number;
}

export class Bumpers extends Place {
  readonly id: ArenaId = 'bumpers';
  readonly bumpers: Bumper[] = ARENA_RULES.bumpers.spots.map(([x, y, radius]) => ({
    x, y, radius, hits: 0, fuse: 0, rest: 0, hitAt: -99,
  }));

  private hit(b: Bumper): void {
    const { game } = this;
    b.hitAt = game.tick;
    game.events.push({ type: 'bounce', x: b.x, y: b.y });
    if (b.rest > 0 || b.fuse > 0) return;
    if (++b.hits < ARENA_RULES.bumpers.hits) return;
    b.hits = 0;
    b.fuse = ARENA_RULES.bumpers.warn;
    game.events.push({ type: 'charging', x: b.x, y: b.y });
  }

  override drag(p: Player): void {
    for (const b of this.bumpers) {
      if (!touching(p.x, p.y, PLAYER.radius, b.x, b.y, b.radius)) continue;
      const d = root(dist2(p.x, p.y, b.x, b.y)) || 1;
      const [nx, ny] = [(p.x - b.x) / d, (p.y - b.y) / d];
      const out = b.radius + PLAYER.radius + 0.5;
      p.x = b.x + (d > 1 ? nx : 1) * out;
      p.y = b.y + ny * out;
      p.pushX = nx * ARENA_RULES.bumpers.fling;
      p.pushY = ny * ARENA_RULES.bumpers.fling;
      p.dashTicks = 0;
      this.hit(b);
    }
  }

  override meets(b: Bullet): Bullet[] {
    for (const o of this.bumpers) {
      if (!touching(b.x, b.y, b.radius, o.x, o.y, o.radius)) continue;
      const d = root(dist2(b.x, b.y, o.x, o.y)) || 1;
      const [nx, ny] = [(b.x - o.x) / d, (b.y - o.y) / d];
      const into = b.vx * nx + b.vy * ny;
      b.x = o.x + nx * (o.radius + b.radius + 0.5);
      b.y = o.y + ny * (o.radius + b.radius + 0.5);
      if (into >= 0) continue;
      b.vx -= 2 * into * nx;
      b.vy -= 2 * into * ny;
      b.aim = aimAlong(b.vx, b.vy);
      const { rangeAfter, longest } = ARENA_RULES.bumpers;
      if (b.flown < longest) {
        b.ticksLeft = Math.max(b.ticksLeft, Math.round(rangeAfter / (this.game.bulletSpeed(b.hostile) * b.pace)));
      }
      this.hit(o);
    }
    return [];
  }

  override step(): void {
    const { game } = this;
    for (const g of flown(game)) {
      for (const b of this.bumpers) {
        if (!touching(g.x, g.y, g.radius, b.x, b.y, b.radius)) continue;
        // They slide around it, instead of being thrown about.
        const d = root(dist2(g.x, g.y, b.x, b.y)) || 1;
        const out = b.radius + g.radius;
        g.x = b.x + ((g.x - b.x) / d) * out;
        g.y = b.y + ((g.y - b.y) / d) * out;
      }
    }
    const { bullets, range, rest } = ARENA_RULES.bumpers;
    for (const b of this.bumpers) {
      if (b.rest > 0) b.rest -= game.rate;
      if (b.fuse <= 0) continue;
      b.fuse -= game.rate;
      if (b.fuse > 0) continue;
      b.fuse = 0;
      b.rest = rest;
      for (let i = 0; i < bullets; i++) {
        const a = Math.floor((i * AIM_STEPS) / bullets);
        const r = b.radius - BULLET.muzzle + 8;
        game.addBullet(b.x + cosAim(a) * r, b.y + sinAim(a) * r, a, { hostile: true, owner: OWNER.arena, range });
      }
      game.events.push({ type: 'shot', x: b.x, y: b.y, aim: 0, hostile: true });
    }
  }

  override coreFits(x: number, y: number): boolean {
    return !this.bumpers.some((b) => touching(x, y, CORE.radius + 22, b.x, b.y, b.radius));
  }
  override avoids(x: number, y: number): boolean {
    return this.bumpers.some((b) => touching(x, y, 34, b.x, b.y, b.radius));
  }
  override state(): number[] {
    return this.bumpers.flatMap((b) => [b.hits, b.fuse, b.rest]);
  }
}

export class Wormholes extends Place {
  readonly id: ArenaId = 'wormholes';
  /** How far they have circled, in aim steps. */
  turned = 0;
  /** You have just come out of one: it does not take you again until you leave it. */
  private through = false;
  private readonly inside = new Set<Ghost>();

  /** 0 and 1 are a pair, and so are 2 and 3. */
  get mouths(): Spot[] {
    const { orbitX, orbitY } = ARENA_RULES.wormholes;
    return [0, 2, 1, 3].map((quarter) => {
      const a = Math.floor(this.turned) + (quarter * AIM_STEPS) / 4 + AIM_STEPS / 8;
      return { x: ARENA.w / 2 + cosAim(a) * orbitX, y: ARENA.h / 2 + sinAim(a) * orbitY };
    });
  }

  private mouthAt(x: number, y: number, extra = 0): number {
    return this.mouths.findIndex((m) => touching(x, y, extra, m.x, m.y, ARENA_RULES.wormholes.radius));
  }

  override drag(p: Player): void {
    const { game } = this;
    const at = this.mouthAt(p.x, p.y);
    if (at < 0) this.through = false;
    if (at < 0 || this.through) return;
    const { x: fromX, y: fromY } = p;
    const out = this.mouths[at ^ 1]!;
    this.through = true;
    p.x = out.x;
    p.y = out.y;
    p.invuln = Math.max(p.invuln, ARENA_RULES.wormholes.safe);
    game.events.push({ type: 'swap', x: p.x, y: p.y, fromX, fromY });
  }

  override meets(b: Bullet): Bullet[] {
    if (b.warped) return [];
    const { mouths } = this;
    const { radius, fan, extraDamage, rangeAfter } = ARENA_RULES.wormholes;
    const at = mouths.findIndex((m) => touching(b.x, b.y, 0, m.x, m.y, radius));
    if (at < 0) return [];
    const [from, to] = [mouths[at]!, mouths[at ^ 1]!];
    b.warped = true;
    b.x = clamp(b.x - from.x + to.x, 1, ARENA.w - 1);
    b.y = clamp(b.y - from.y + to.y, 1, ARENA.h - 1);
    b.ticksLeft = Math.max(b.ticksLeft, Math.round(rangeAfter / (this.game.bulletSpeed(b.hostile) * b.pace)));
    return [fan, -fan].map((turn) => {
      const extra: Bullet = { ...b, damage: b.damage * extraDamage, pierced: b.pierced && [...b.pierced] };
      this.game.setAim(extra, b.aim + turn);
      return extra;
    });
  }

  override step(): void {
    const { game } = this;
    this.turned = (this.turned + ARENA_RULES.wormholes.turn * game.rate) % AIM_STEPS;
    for (const g of [...this.inside]) if (!g.alive || this.mouthAt(g.x, g.y) < 0) this.inside.delete(g);
    for (const g of flown(game)) {
      const at = this.mouthAt(g.x, g.y);
      if (at < 0 || this.inside.has(g)) continue;
      const out = this.mouths[at ^ 1]!;
      this.inside.add(g);
      g.x = out.x;
      g.y = out.y;
      game.events.push({ type: 'arrived', x: g.x, y: g.y, round: g.round });
    }
  }

  /** Enemies know the way: whoever is closer through a wormhole takes it. */
  override route(from: Spot, to: Spot): Spot | null {
    let best = root(dist2(from.x, from.y, to.x, to.y));
    let via: Spot | null = null;
    const { mouths } = this;
    mouths.forEach((m, i) => {
      const out = mouths[i ^ 1]!;
      const d = root(dist2(from.x, from.y, m.x, m.y)) + root(dist2(out.x, out.y, to.x, to.y)) + 90;
      if (d < best) [best, via] = [d, m];
    });
    return via;
  }

  override coreFits(x: number, y: number): boolean {
    return this.mouthAt(x, y, CORE.radius + 14) < 0;
  }
  override avoids(x: number, y: number): boolean {
    return this.mouthAt(x, y, 60) >= 0;
  }
  override state(): number[] {
    return [this.turned, this.through ? 1 : 0, this.inside.size];
  }
}

export interface Hand {
  length: number;
  /** In aim steps. */
  at: number;
  turn: number;
}

export class Clockwork extends Place {
  readonly id: ArenaId = 'clockwork';
  readonly x = ARENA.w / 2;
  readonly y = ARENA.h / 2;
  readonly hands: Hand[] = ARENA_RULES.clockwork.hands.map(([length, turn], i) => ({
    length, turn, at: AIM_STEPS * (i ? 0.25 : 0.75),
  }));
  /** Ticks until the clock strikes. */
  strikesIn: number = ARENA_RULES.clockwork.strikes;
  way = 1;
  private waits: number = ARENA_RULES.clockwork.first;

  get pace(): number {
    const { perRound, most } = ARENA_RULES.clockwork;
    return Math.min(most, 1 + perRound * (this.game.round - 1)) * this.game.difficulty.enemyPace;
  }

  override step(): void {
    const { game } = this;
    const { width, strikes, warn } = ARENA_RULES.clockwork;
    if (this.waits > 0) {
      this.waits -= game.rate;
      return;
    }
    const before = this.strikesIn;
    this.strikesIn -= game.rate;
    if (before > warn && this.strikesIn <= warn) game.events.push({ type: 'charging', x: this.x, y: this.y });
    if (this.strikesIn <= 0) {
      this.strikesIn = strikes;
      this.way = -this.way;
      game.events.push({ type: 'strike', x: this.x, y: this.y });
    }
    for (const h of this.hands) {
      h.at = (h.at + h.turn * this.way * this.pace * game.rate + AIM_STEPS) % AIM_STEPS;
      const [dx, dy] = [cosAim(Math.floor(h.at)), sinAim(Math.floor(h.at))];
      for (const o of game.bodies) {
        const [x, y] = [o.x - this.x, o.y - this.y];
        const along = x * dx + y * dy;
        const off = Math.abs(y * dx - x * dy);
        if (along < 0 || along > h.length + PLAYER.radius || off > width + PLAYER.radius - 4) continue;
        if (game.player.invuln === 0) game.hurtPlayer('hand', 0);
      }
    }
  }

  override avoids(x: number, y: number): boolean {
    return touching(x, y, 0, this.x, this.y, 170);
  }
  override state(): number[] {
    return [this.strikesIn, this.way, this.waits, ...this.hands.map((h) => h.at)];
  }
}

export interface Ember {
  x: number;
  y: number;
  age: number;
  /** You have moved away from it since. */
  left: boolean;
}

export class Embers extends Place {
  readonly id: ArenaId = 'embers';
  embers: Ember[] = [];
  private last: Spot | null = null;

  get life(): number {
    const { life, perRound, mostRounds } = ARENA_RULES.embers;
    return life + perRound * Math.min(mostRounds, this.game.round - 1);
  }

  override step(): void {
    const { game } = this;
    const { apart, radius, lights, near } = ARENA_RULES.embers;
    const p = game.player;
    for (const e of this.embers) {
      e.left ||= !touching(p.x, p.y, near, e.x, e.y, 0);
      e.age = e.left ? e.age + game.rate : Math.min(lights - 1, e.age + game.rate);
    }
    this.embers = this.embers.filter((e) => e.age < this.life);
    if (game.dashed) this.last = null;
    else if (!this.last || dist2(p.x, p.y, this.last.x, this.last.y) >= apart * apart) {
      this.last = { x: p.x, y: p.y };
      this.embers.push({ x: p.x, y: p.y, age: 0, left: false });
    }
    if (p.invuln > 0) return;
    const hit = this.embers.some((e) => e.age >= lights && touching(p.x, p.y, PLAYER.radius - 4, e.x, e.y, radius));
    if (hit) game.hurtPlayer('embers', 0);
  }

  override state(): number[] {
    return this.embers.flatMap((e) => [e.x, e.y, e.age]);
  }
}

export class Grinder extends Place {
  readonly id: ArenaId = 'grinder';
  /** 1: the outer belts run right and the middle one left. -1: the other way around. */
  way = 1;
  turnsIn: number = ARENA_RULES.grinder.turns;
  /** How far the belts have moved, for drawing. */
  moved = 0;

  private get speed(): number {
    const { speed, perRound, most } = ARENA_RULES.grinder;
    return speed * Math.min(most, 1 + perRound * (this.game.round - 1)) * this.game.difficulty.enemyPace;
  }

  laneWay(lane: number): number {
    return lane === 1 ? -this.way : this.way;
  }

  private pull(y: number): number {
    const { lanes } = ARENA_RULES.grinder;
    return this.laneWay(clamp(Math.floor((y / ARENA.h) * lanes), 0, lanes - 1)) * this.speed * this.game.rate;
  }

  override drag(p: Player): void {
    p.x += this.pull(p.y);
  }

  override step(): void {
    const { game } = this;
    const { turns, warn, teeth, knock, enemies } = ARENA_RULES.grinder;
    const before = this.turnsIn;
    this.turnsIn -= game.rate;
    if (before > warn && this.turnsIn <= warn) game.events.push({ type: 'charging', x: ARENA.w / 2, y: ARENA.h / 2 });
    if (this.turnsIn <= 0) {
      this.turnsIn = turns;
      this.way = -this.way;
    }
    this.moved += this.way * this.speed * game.rate;
    for (const g of flown(game)) g.x = clamp(g.x + this.pull(g.y) * enemies, g.radius + teeth, ARENA.w - g.radius - teeth);
    for (const c of [...game.cores]) {
      c.x += this.pull(c.y);
      if (c.x < teeth + CORE.radius || c.x > ARENA.w - teeth - CORE.radius) game.loseCore(c);
    }
    const p = game.player;
    const inward = p.x - PLAYER.radius < teeth ? 1 : p.x + PLAYER.radius > ARENA.w - teeth ? -1 : 0;
    if (inward === 0 || p.invuln > 0) return;
    p.pushX = inward * knock;
    game.hurtPlayer('grinder', 0);
  }

  override coreFits(x: number): boolean {
    return x > 190 && x < ARENA.w - 190;
  }
  override avoids(x: number): boolean {
    return x < 110 || x > ARENA.w - 110;
  }
  override state(): number[] {
    return [this.way, this.turnsIn];
  }
}

const MAKE: Record<ArenaId, new (game: Game) => Place> = {
  bumpers: Bumpers, wormholes: Wormholes, clockwork: Clockwork, embers: Embers, grinder: Grinder,
};
export const createArena = (id: ArenaId, game: Game): Place => new MAKE[id](game);
