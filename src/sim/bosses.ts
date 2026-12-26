import { ARENA, BULLET, PLAYER } from '../config/balance';
import { TITAN, type TitanId } from '../config/bosses';
import { titanOwner } from '../config/enemies';
import { addEnemy } from './enemies';
import type { Game, Ghost } from './game';
import { AIM_STEPS, aimAlong, aimOff, clamp, cosAim, dist2, sinAim, turnAim } from './math';

type Spot = { x: number; y: number };

const towards = (from: Spot, to: Spot): number => aimAlong(to.x - from.x, to.y - from.y);
const move = (g: Ghost, aim: number, distance: number): void => {
  g.x += cosAim(aim) * distance;
  g.y += sinAim(aim) * distance;
};

/**
 * A boss of its own kind, made of one or more pieces. The pieces are ghosts to the rest of the
 * game, so every weapon, upgrade and twist works on them. The fight is over once it is beaten.
 */
export abstract class Titan {
  abstract readonly id: TitanId;
  constructor(protected readonly game: Game) {}

  /** Places its pieces, with this many hit points in all. */
  abstract begin(hp: number): void;
  protected abstract act(): void;
  /** One of its pieces has just been broken. */
  broken(_g: Ghost): void {}
  abstract get beaten(): boolean;
  /** What to do now, for the top of the screen. */
  abstract get goal(): string;
  /** Everything that could make two fights differ. */
  abstract state(): number[];

  protected age = 0;

  step(): void {
    const { rate } = this.game;
    this.age += rate;
    const before = this.pieces.map((g) => [g, g.x, g.y] as const);
    this.act();
    for (const [g, x, y] of before) {
      g.vx = g.x - x;
      g.vy = g.y - y;
    }
  }

  get pieces(): Ghost[] {
    return this.game.ghosts.filter((g) => g.alive && g.role === 'titan');
  }

  protected add(x: number, y: number, radius: number, hp: number): Ghost {
    const g = this.game.createGhost('titan', null, radius, Math.max(1, Math.round(hp)));
    Object.assign(g, { x, y, round: titanOwner(this.id), aim: AIM_STEPS / 4 });
    this.game.ghosts.push(g);
    return g;
  }

  protected you(from: Spot): Spot {
    return this.game.nearestBody(from.x, from.y);
  }

  protected shoot(from: Spot, aim: number, range: number, ahead = 0, pace = 1): void {
    this.game.addBullet(from.x + cosAim(aim) * ahead, from.y + sinAim(aim) * ahead, aim & (AIM_STEPS - 1), {
      hostile: true, owner: titanOwner(this.id), range, pace,
    });
  }

  protected bang(from: Spot): void {
    this.game.events.push({ type: 'shot', x: from.x, y: from.y, aim: 0, hostile: true });
  }

  /** Keeps a piece inside. True if a wall was in its way. */
  protected keepIn(g: Ghost): boolean {
    const { x0, y0, x1, y1 } = this.game.field;
    const [x, y] = [g.x, g.y];
    g.x = clamp(x, Math.min(x0 + g.radius, (x0 + x1) / 2), Math.max(x1 - g.radius, (x0 + x1) / 2));
    g.y = clamp(y, Math.min(y0 + g.radius, (y0 + y1) / 2), Math.max(y1 - g.radius, (y0 + y1) / 2));
    return g.x !== x || g.y !== y;
  }
}

/** A Splitter that goes on splitting. */
export class Colossus extends Titan {
  readonly id: TitanId = 'colossus';
  /** Of each piece: how often it was split, and ticks until it fires. */
  readonly parts = new Map<Ghost, { size: number; left: number }>();
  private each = 0;

  begin(hp: number): void {
    // Each of the four sizes takes as long as the others.
    this.each = hp / 4;
    this.spawn(ARENA.w / 2, ARENA.h * 0.3, 0, AIM_STEPS / 8);
  }

  private spawn(x: number, y: number, size: number, aim: number): Ghost {
    const g = this.add(x, y, TITAN.colossus.radius[size]!, this.each / (1 << size));
    g.aim = aim & (AIM_STEPS - 1);
    this.parts.set(g, { size, left: TITAN.colossus.every[size]! * (0.6 + 0.4 * this.game.rng.next()) });
    return g;
  }

  protected act(): void {
    const { game } = this;
    const { speed, every, ways, range, miss } = TITAN.colossus;
    for (const [g, part] of this.parts) {
      if (!g.alive) continue;
      move(g, g.aim, speed[part.size]! * game.difficulty.enemyPace * game.rate);
      g.x += g.pushX * game.rate;
      g.y += g.pushY * game.rate;
      g.pushX *= 1 - 0.1 * game.rate;
      g.pushY *= 1 - 0.1 * game.rate;
      if (this.keepIn(g)) g.aim = (towards(g, this.you(g)) + Math.floor(game.rng.range(-miss, miss))) & (AIM_STEPS - 1);
      const count = ways[part.size]!;
      if (count === 0) continue;
      part.left -= game.rate;
      if (part.left > 0) continue;
      part.left = every[part.size]!;
      const from = towards(g, this.you(g)) + (count > 3 ? Math.floor(AIM_STEPS / count / 2) : 0);
      for (let i = 0; i < count; i++) {
        const a = count > 3 ? from + Math.floor((i * AIM_STEPS) / count) : from + (i - 1) * 70;
        this.shoot(g, a, range, g.radius - BULLET.muzzle);
      }
      this.bang(g);
    }
  }

  override broken(g: Ghost): void {
    const part = this.parts.get(g)!;
    this.parts.delete(g);
    if (part.size === 3) return;
    const { throwOut } = TITAN.colossus;
    const across = towards(g, this.you(g)) + AIM_STEPS / 4;
    for (const a of [across, across + AIM_STEPS / 2]) {
      const half = this.spawn(g.x, g.y, part.size + 1, a);
      half.pushX = cosAim(a) * throwOut;
      half.pushY = sinAim(a) * throwOut;
    }
  }

  get beaten(): boolean {
    return this.parts.size === 0;
  }
  get goal(): string {
    return this.parts.size === 1 && [...this.parts.values()][0]!.size === 0
      ? 'Break it apart!' : `${this.parts.size} ${this.parts.size === 1 ? 'piece' : 'pieces'} left`;
  }
  state(): number[] {
    return [...this.parts.values()].flatMap((p) => [p.size, p.left]);
  }
}

/** A line about to turn into a beam. */
export interface SightLine extends Spot {
  aim: number;
  /** Ticks until it fires. It stops moving for the last few of them. */
  left: number;
  warn: number;
  /** Aim steps it turns per tick, or follows you with, until then. */
  turn: number;
  follows: boolean;
  /** Starts at the eye itself, and moves with it. */
  own: boolean;
}

const MOVES = ['fan', 'grid', 'cross', 'aimed'] as const;

/** A Sniper that aims everywhere at once. */
export class Overseer extends Titan {
  readonly id: TitanId = 'overseer';
  lines: SightLine[] = [];
  private eye!: Ghost;
  private rest: number = TITAN.grace;
  private count = 0;
  private shots = 0;
  private way = 1;

  begin(hp: number): void {
    this.eye = this.add(ARENA.w / 2, ARENA.h * 0.25, TITAN.overseer.radius, hp);
  }

  private line(at: Spot, aim: number, warn: number, turn = 0, own = false, follows = false): void {
    this.lines.push({ x: at.x, y: at.y, aim: aim & (AIM_STEPS - 1), left: warn, warn, turn, follows, own });
  }

  private aimAll(what: (typeof MOVES)[number]): void {
    const { game, eye } = this;
    const T = TITAN.overseer;
    const at = towards(eye, this.you(eye));
    switch (what) {
      case 'fan': {
        // You are never on a line at first, but it sways.
        this.way = -this.way;
        for (let i = 0; i < T.fan.lines; i++) {
          this.line(eye, at + (i - T.fan.lines / 2 + 0.5) * T.fan.apart, T.fan.warn, T.fan.sway * this.way, true);
        }
        break;
      }
      case 'grid': {
        const upright = game.rng.next() < 0.5;
        const { apart, warn } = T.grid;
        const offset = game.rng.next() * apart;
        for (let d = offset; d < (upright ? ARENA.w : ARENA.h); d += apart) {
          this.line(upright ? { x: d, y: 0 } : { x: 0, y: d }, upright ? AIM_STEPS / 4 : 0, warn);
        }
        break;
      }
      case 'cross':
        this.way = -this.way;
        for (let i = 0; i < T.cross.arms; i++) {
          this.line(eye, at + ((i + 0.5) * AIM_STEPS) / T.cross.arms, T.cross.warn, T.cross.turn * this.way, true);
        }
        break;
      case 'aimed':
        this.shots = T.aimed.shots - 1;
        this.line(eye, at, T.aimed.warn, T.aimed.turn, true, true);
    }
    // Slow ones, so the gap you found does not stay safe.
    const { count, pace, range } = T.orbs;
    for (let i = 0; i < count; i++) {
      this.shoot(eye, at + Math.floor(((i + 0.5) * AIM_STEPS) / count), range, T.radius - BULLET.muzzle, pace);
    }
    game.events.push({ type: 'charging', x: eye.x, y: eye.y });
  }

  protected act(): void {
    const { game, eye } = this;
    const { speed, near, far, rest, lock, width, aimed, rage } = TITAN.overseer;
    const { rate } = game;
    const pace = game.difficulty.enemyPace;
    const you = this.you(eye);
    const to = towards(eye, you);
    eye.aim = turnAim(eye.aim, to, Math.ceil(16 * rate));
    if (this.lines.length === 0) {
      const d2 = dist2(eye.x, eye.y, you.x, you.y);
      const way = d2 < near * near ? to + AIM_STEPS / 2 : d2 > far * far ? to : to + (AIM_STEPS / 4) * this.way;
      move(eye, way, speed * pace * rate);
      // Along the wall and not into it.
      if (this.keepIn(eye)) move(eye, towards(eye, { x: ARENA.w / 2, y: ARENA.h / 2 }), speed * pace * rate);
      this.rest -= rate * pace;
      if (this.rest > 0) return;
      this.aimAll(MOVES[this.count++ % MOVES.length]!);
      if (eye.hp < eye.maxHp * rage && this.count % 4 !== 2) this.aimAll(this.count % 2 ? 'aimed' : 'grid');
      return;
    }
    const firing: SightLine[] = [];
    for (const l of this.lines) {
      if (l.own) [l.x, l.y] = [eye.x, eye.y];
      l.left -= rate;
      if (l.left > lock) {
        l.aim = l.follows ? turnAim(Math.floor(l.aim), towards(l, you), Math.ceil(l.turn * rate))
          : (l.aim + l.turn * rate + AIM_STEPS) % AIM_STEPS;
      } else if (l.left <= 0) firing.push(l);
    }
    if (firing.length === 0) return;
    this.lines = this.lines.filter((l) => l.left > 0);
    for (const l of firing) {
      const a = Math.floor(l.aim);
      const [dx, dy] = [cosAim(a), sinAim(a)];
      game.events.push({ type: 'beam', x: l.x, y: l.y, aim: a, hostile: true, reach: ARENA.w * 2, radius: width / 2, charged: false });
      const hit = game.bodies.some((o) => (o.x - l.x) * dx + (o.y - l.y) * dy > 0
        && Math.abs((o.y - l.y) * dx - (o.x - l.x) * dy) < width / 2 + PLAYER.radius - 2);
      if (hit && game.player.invuln === 0) game.hurtPlayer('beam', eye.round);
    }
    if (this.shots > 0 && firing.some((l) => l.follows)) {
      this.shots--;
      this.line(eye, to, aimed.again, aimed.turn, true, true);
    }
    if (this.lines.length === 0) this.rest = rest;
  }

  get beaten(): boolean {
    return !this.eye.alive;
  }
  get goal(): string {
    return this.lines.length ? 'Find the gap!' : 'Now shoot it!';
  }
  state(): number[] {
    return [this.rest, this.count, this.shots, this.way, ...this.lines.flatMap((l) => [l.x, l.y, l.aim, l.left])];
  }
}

export class Hive extends Titan {
  readonly id: TitanId = 'hive';
  core!: Ghost;
  /** Null: broken, and growing back. */
  cells: (Ghost | null)[] = [];
  /** Ticks until the next cell is back. */
  regrow: number = TITAN.hive.regrow;
  private turned = 0;
  private sends: number = TITAN.grace;
  private ring: number = TITAN.hive.ring;
  private cellHp = 1;

  begin(hp: number): void {
    const { radius, cells, cellShare } = TITAN.hive;
    this.cellHp = hp * cellShare;
    this.core = this.add(ARENA.w / 2, ARENA.h / 2, radius, hp * (1 - cells * cellShare));
    this.cells = Array.from({ length: cells }, () => null);
    this.cells.forEach((_, i) => this.grow(i));
  }

  private spotOf(i: number): Spot {
    const { cells, orbit } = TITAN.hive;
    const a = Math.floor(this.turned + (i * AIM_STEPS) / cells);
    return { x: this.core.x + cosAim(a) * orbit, y: this.core.y + sinAim(a) * orbit };
  }

  private grow(i: number): void {
    const { x, y } = this.spotOf(i);
    this.cells[i] = this.add(x, y, TITAN.hive.cellRadius, this.cellHp);
  }

  protected act(): void {
    const { game, core } = this;
    const { speed, turn, every, most, regrow, ring, ways, range, orbit, cellRadius } = TITAN.hive;
    const { rate } = game;
    const pace = game.difficulty.enemyPace;
    move(core, towards(core, this.you(core)), speed * pace * rate);
    const { x0, y0, x1, y1 } = game.field;
    const m = Math.min(orbit + cellRadius, (x1 - x0) / 2, (y1 - y0) / 2);
    core.x = clamp(core.x, x0 + m, x1 - m);
    core.y = clamp(core.y, y0 + m, y1 - m);
    this.turned = (this.turned + turn * rate) % AIM_STEPS;
    const alive = this.cells.filter((c) => c !== null);
    this.cells.forEach((c, i) => c && Object.assign(c, this.spotOf(i)));

    if (alive.length < this.cells.length) {
      this.regrow -= rate;
      if (this.regrow <= 0) {
        this.regrow = regrow;
        this.grow(this.cells.indexOf(null));
      }
    }
    this.sends -= rate * pace;
    if (this.sends <= 0) {
      this.sends = every;
      const out = game.ghosts.filter((g) => g.alive && g.role === 'npc').length;
      const from = alive[Math.floor(game.rng.next() * alive.length)];
      if (from && out < most) {
        const g = addEnemy(game, 'chaser', from.x, from.y, true);
        const a = towards(core, from);
        g.pushX = cosAim(a) * 7;
        g.pushY = sinAim(a) * 7;
        game.events.push({ type: 'arrived', x: g.x, y: g.y, round: g.round });
      }
    }
    // The barer it is, the more it defends itself.
    this.ring -= rate * pace * (1 + (this.cells.length - alive.length) / this.cells.length);
    if (this.ring > 0) return;
    this.ring = ring * 2;
    const from = Math.floor(game.rng.next() * AIM_STEPS);
    for (let i = 0; i < ways; i++) this.shoot(core, from + Math.floor((i * AIM_STEPS) / ways), range, 14);
    this.bang(core);
  }

  override broken(g: Ghost): void {
    const i = this.cells.indexOf(g);
    if (i < 0) return;
    if (this.cells.every((c) => c !== null)) this.regrow = TITAN.hive.regrow;
    this.cells[i] = null;
  }

  get beaten(): boolean {
    return !this.core.alive;
  }
  get goal(): string {
    const left = this.cells.filter((c) => c !== null).length;
    return left > 2 ? `Break the cells: ${left} left` : 'Hit the core!';
  }
  state(): number[] {
    return [this.turned, this.sends, this.ring, this.regrow, ...this.cells.map((c) => c?.hp ?? -1)];
  }
}

export class Serpent extends Titan {
  readonly id: TitanId = 'serpent';
  head!: Ghost;
  /** From the neck to the tail. */
  body: Ghost[] = [];
  /** Where the head was, newest first, one for every few pixels it moved. */
  private path: Spot[] = [];
  private lungeIn: number = TITAN.serpent.lunge.every;
  /** Above 0 while it lunges. */
  private lunging = 0;
  private shotIn: number = TITAN.grace;
  private shooter = 0;
  private wave = 0;

  private static readonly step = 6;

  begin(hp: number): void {
    const { head, body, parts, tailShare, apart } = TITAN.serpent;
    this.head = this.add(ARENA.w / 2, 110, head, hp * (1 - parts * tailShare));
    this.head.aim = 0;
    for (let i = 0; i < (parts + 1) * apart; i += Serpent.step) this.path.push({ x: ARENA.w / 2 - i, y: 110 });
    this.body = Array.from({ length: parts }, () => this.add(0, 0, body, hp * tailShare));
    this.arm();
    this.follow();
  }

  /** Only the last one can be hurt. */
  private arm(): void {
    this.head.shielded = this.body.length > 0;
    this.body.forEach((g, i) => (g.shielded = i < this.body.length - 1));
  }

  get aiming(): boolean {
    return this.lunging === 0 && this.lungeIn <= TITAN.serpent.lunge.warn;
  }

  private follow(): void {
    const per = TITAN.serpent.apart / Serpent.step;
    this.body.forEach((g, i) => {
      const at = this.path[Math.min(this.path.length - 1, Math.round((i + 1) * per))]!;
      const before = this.path[Math.min(this.path.length - 1, Math.round((i + 1) * per) - 1)]!;
      Object.assign(g, at);
      if (at.x !== before.x || at.y !== before.y) g.aim = towards(at, before);
    });
  }

  protected act(): void {
    const { game, head } = this;
    const { speed, faster, parts, turn, lunge, shot, range } = TITAN.serpent;
    const { rate } = game;
    const pace = game.difficulty.enemyPace * (1 + faster * (parts - this.body.length));
    const to = towards(head, this.you(head));
    this.lungeIn -= rate;
    this.wave += rate;
    let distance = speed * pace * rate;
    if (this.lunging > 0) {
      this.lunging = Math.max(0, this.lunging - rate);
      distance = lunge.speed * rate;
      if (this.lunging === 0) this.lungeIn = lunge.every;
    } else if (this.lungeIn <= 0) {
      this.lunging = lunge.ticks;
      game.events.push({ type: 'bossRam', x: head.x, y: head.y });
    } else if (this.aiming) {
      // It holds its line, so a sidestep works.
      if (this.lungeIn + rate > lunge.warn) {
        head.aim = to;
        game.events.push({ type: 'charging', x: head.x, y: head.y });
      }
      distance *= 0.15;
    } else {
      const weave = Math.floor(sinAim(Math.floor(this.wave * 7)) * 90);
      head.aim = turnAim(head.aim, (to + weave) & (AIM_STEPS - 1), Math.ceil(turn * rate));
    }
    move(head, head.aim, distance);
    if (this.keepIn(head) && this.lunging > 0) {
      this.lunging = 0;
      this.lungeIn = lunge.every;
    }
    for (let at = this.path[0]!; dist2(head.x, head.y, at.x, at.y) >= Serpent.step * Serpent.step; at = this.path[0]!) {
      const a = towards(at, head);
      this.path.unshift({ x: at.x + cosAim(a) * Serpent.step, y: at.y + sinAim(a) * Serpent.step });
    }
    this.path.length = Math.min(this.path.length, Math.ceil(((parts + 2) * TITAN.serpent.apart) / Serpent.step));
    this.follow();

    this.shotIn -= rate * game.difficulty.enemyPace;
    if (this.shotIn > 0) return;
    this.shotIn = shot;
    // Pieces take turns, so shots come from all along its body.
    const g = this.body[(this.shooter += 3) % Math.max(1, this.body.length)] ?? head;
    this.shoot(g, towards(g, this.you(g)), range);
    this.bang(g);
  }

  override broken(g: Ghost): void {
    this.body = this.body.filter((o) => o !== g);
    this.arm();
  }

  get beaten(): boolean {
    return !this.head.alive;
  }
  get goal(): string {
    return this.body.length ? `Shoot its tail: ${this.body.length} left` : 'Now the head!';
  }
  state(): number[] {
    return [this.lungeIn, this.lunging, this.shotIn, this.shooter, this.wave, this.path.length, this.body.length];
  }
}

export class Warden extends Titan {
  readonly id: TitanId = 'warden';
  body!: Ghost;
  private way = 1;
  private turnsIn: number = TITAN.warden.turnsFor;
  private streamIn: number = TITAN.grace;
  slamIn: number = TITAN.warden.slam.every;
  private shots = 0;
  /** Before rounding, so slow motion does not lose any of it. */
  private open = AIM_STEPS / 4;

  begin(hp: number): void {
    this.body = this.add(ARENA.w / 2, ARENA.h / 2, TITAN.warden.radius, hp);
    this.body.gap = AIM_STEPS / 4;
  }

  /** 0 to 1 while it gets ready to let go in every direction but one. */
  get glow(): number {
    const { warn } = TITAN.warden.slam;
    return clamp(1 - this.slamIn / warn, 0, 1);
  }

  protected act(): void {
    const { game, body } = this;
    const { speed, gap, turn, angry, turnsFor, stream, range, slam } = TITAN.warden;
    const { rate } = game;
    const pace = game.difficulty.enemyPace;
    const glowing = this.glow > 0;
    if (!glowing) {
      move(body, towards(body, this.you(body)), speed * pace * rate);
      this.keepIn(body);
    }
    this.turnsIn -= rate;
    if (this.turnsIn <= 0) {
      this.turnsIn = turnsFor * (0.6 + 0.8 * game.rng.next());
      this.way = -this.way;
    }
    // It holds still while it glows, so there is time to get to the gap.
    const share = 1 - body.hp / body.maxHp;
    if (!glowing) this.open = (this.open + (turn + (angry - turn) * share) * pace * this.way * rate + AIM_STEPS) % AIM_STEPS;
    body.gap = body.aim = Math.floor(this.open);

    const before = this.slamIn;
    this.slamIn -= rate;
    if (before > slam.warn && this.slamIn <= slam.warn) game.events.push({ type: 'charging', x: body.x, y: body.y });
    if (this.slamIn <= 0) {
      this.slamIn = slam.every;
      for (let i = 0; i < slam.bullets; i++) {
        const a = Math.floor((i * AIM_STEPS) / slam.bullets);
        if (Math.abs(aimOff(body.gap, a)) > gap / 2 + 12) this.shoot(body, a, slam.range, body.radius - BULLET.muzzle);
      }
      game.events.push({ type: 'bossRam', x: body.x, y: body.y });
    }
    this.streamIn -= rate * pace;
    if (glowing || this.streamIn > 0) return;
    this.streamIn = stream;
    // Sweeps from one edge of the gap to the other and back.
    const sweep = sinAim(Math.floor(++this.shots * 57)) * (gap / 2 - 20);
    this.shoot(body, Math.floor(this.open + sweep), range, 20);
    if (this.shots % 2 === 0) this.bang(body);
  }

  get beaten(): boolean {
    return !this.body.alive;
  }
  get goal(): string {
    return this.glow > 0 ? 'Get to the gap!' : 'Shoot through the gap';
  }
  state(): number[] {
    return [this.way, this.turnsIn, this.streamIn, this.slamIn, this.shots, this.open];
  }
}

const MAKE: Record<TitanId, new (game: Game) => Titan> = {
  colossus: Colossus, overseer: Overseer, hive: Hive, serpent: Serpent, warden: Warden,
};
export const createTitan = (id: TitanId, game: Game): Titan => new MAKE[id](game);
