import { ARENA, CORE, PLAYER } from '../config/balance';
import { ownerOf } from '../config/enemies';
import { TWIST, type TwistId } from '../config/twists';
import type { Core, Game, Ghost, Player } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, touching } from './math';
import { Twist } from './twist';

/** Keeps this many mines lying around. */
export class Minefield {
  private wait = 0;
  constructor(private readonly game: Game, private readonly count: number) {}

  begin(): void {
    for (let i = 0; i < this.count; i++) this.lay();
  }

  step(): void {
    const left = this.game.bombs.filter((b) => b.lasting).length;
    if (left >= this.count) {
      this.wait = TWIST.mines.back;
      return;
    }
    this.wait -= this.game.rate;
    if (this.wait > 0) return;
    this.wait = TWIST.mines.back;
    this.lay();
  }

  private lay(): void {
    const { game } = this;
    const { apart, fromYou, radius } = TWIST.mines;
    const { x0, y0, x1, y1 } = game.field;
    for (let i = 0; i < 30; i++) {
      const x = game.rng.range(x0 + 50, x1 - 50);
      const y = game.rng.range(y0 + 50, y1 - 50);
      const clear = game.bodies.every((b) => dist2(x, y, b.x, b.y) >= fromYou * fromYou)
        && game.bombs.every((b) => !b.lasting || dist2(x, y, b.x, b.y) >= apart * apart);
      if (!clear) continue;
      game.addBomb('mine', x, y, ownerOf('mine'), { radius, lasting: true });
      return;
    }
  }

  get state(): number {
    return this.wait;
  }
}

export class Blackout extends Twist {
  readonly id: TwistId = 'blackout';
  /** How far you see. */
  light: number = TWIST.blackout.light;
  /** Flashes in the dark: a core, or something that wants you to think so. */
  glows: { x: number; y: number; left: number; fake: boolean }[] = [];
  private wait = 20;
  private readonly mines = new Minefield(this.game, TWIST.blackout.mines);
  private laid = false;

  override step(): void {
    const { game } = this;
    const { light, flash, glowEvery, glow, fakes } = TWIST.blackout;
    if (!this.laid) {
      this.laid = true;
      this.mines.begin();
    }
    this.mines.step();
    // Your muzzle flash lights things up, but Lurkers hear it.
    const goal = game.player.heat > 0 ? flash : light;
    this.light += clamp(goal - this.light, -2, 8);
    for (const g of this.glows) g.left -= game.rate;
    this.glows = this.glows.filter((g) => g.left > 0);
    this.wait -= game.rate;
    if (this.wait > 0) return;
    this.wait = glowEvery;
    const fake = game.rng.next() < fakes;
    const lurkers = game.ghosts.filter((g) => g.alive && g.npc?.kind === 'lurker');
    const from: { x: number; y: number }[] = fake && lurkers.length > 0 ? lurkers : game.cores;
    const spot = from[Math.floor(game.rng.next() * from.length)];
    if (spot) this.glows.push({ x: spot.x, y: spot.y, left: glow, fake: from === lurkers });
  }

  override sees(x: number, y: number): boolean {
    return this.game.bodies.some((b) => dist2(x, y, b.x, b.y) < this.light * this.light);
  }

  override state(): number[] {
    return [this.light, this.wait, this.mines.state, ...this.glows.flatMap((g) => [g.x, g.y, g.left])];
  }
}

export class Shrink extends Twist {
  readonly id: TwistId = 'shrink';
  /** 0: all the way out. 1: all the way in. */
  closed = 0;

  override step(): void {
    const { game } = this;
    const { close, startAfter, maxX, maxY, knock } = TWIST.shrink;
    if (game.tick >= startAfter) this.closed = Math.min(game.boss?.titan ? TWIST.shrink.titanMost : 1, this.closed + game.rate / close);
    const x = maxX * this.closed;
    const y = maxY * this.closed;
    game.field = { x0: x, y0: y, x1: ARENA.w - x, y1: ARENA.h - y };
    const { x0, y0, x1, y1 } = game.field;
    for (const c of [...game.cores]) {
      if (c.x > x0 + 6 && c.x < x1 - 6 && c.y > y0 + 6 && c.y < y1 - 6) continue;
      game.loseCore(c);
    }
    const p = game.player;
    const r = PLAYER.radius;
    const dx = p.x - r < x0 ? 1 : p.x + r > x1 ? -1 : 0;
    const dy = p.y - r < y0 ? 1 : p.y + r > y1 ? -1 : 0;
    // Before they start moving, these are walls like any other.
    if ((dx === 0 && dy === 0) || this.closed === 0) return;
    if (p.invuln === 0) {
      game.hurtPlayer('walls', 0);
      p.pushX = dx * knock;
      p.pushY = dy * knock;
    }
    p.x = clamp(p.x, x0 + r, x1 - r);
    p.y = clamp(p.y, y0 + r, y1 - r);
    game.mirrorTwin();
  }

  override smashed(): void {
    this.closed = Math.max(0, this.closed - TWIST.shrink.pushBack);
  }
  override killed(g: Ghost): void {
    if (g.role === 'self' || g.role === 'titan') this.smashed();
  }

  /** Right beside a wall, so you have to go there before it does. */
  override coreSpot(): [number, number] {
    const { rng, field: { x0, y0, x1, y1 } } = this.game;
    const [near, far] = TWIST.shrink.beside;
    const d = rng.range(near, far) + PLAYER.radius;
    const side = Math.floor(rng.next() * 4);
    const x = rng.range(x0 + d, x1 - d);
    const y = rng.range(y0 + d, y1 - d);
    return side === 0 ? [x0 + d, y] : side === 1 ? [x1 - d, y] : side === 2 ? [x, y0 + d] : [x, y1 - d];
  }

  override state(): number[] {
    return [this.closed];
  }
}

export interface LaserBeam {
  /** Runs from top to bottom and sweeps sideways, or the other way around. */
  upright: boolean;
  at: number;
  way: 1 | -1;
  /** Centre of the gap. */
  gap: number;
  /** Ticks of warning left. */
  warn: number;
}

export class Lasers extends Twist {
  readonly id: TwistId = 'lasers';
  beams: LaserBeam[] = [];
  private wait: number = TWIST.lasers.first;
  private upright = true;
  private smashedSoFar = 0;

  override step(): void {
    const { game } = this;
    const { every, warn, speed, perCore, fastest, gap, width, crossed } = TWIST.lasers;
    const pace = Math.min(fastest, 1 + perCore * this.smashedSoFar) * game.difficulty.enemyPace;
    this.wait -= game.rate * pace;
    if (this.wait <= 0) {
      this.wait = every;
      for (let i = 0; i < (game.round >= crossed && this.smashedSoFar % 2 === 1 ? 2 : 1); i++) {
        this.upright = !this.upright;
        const long = this.upright ? ARENA.h : ARENA.w;
        const way = game.rng.next() < 0.5 ? 1 : -1;
        this.beams.push({
          upright: this.upright, way, warn, gap: game.rng.range(gap, long - gap),
          at: way > 0 ? 0 : this.upright ? ARENA.w : ARENA.h,
        });
      }
      const [b] = this.beams.slice(-1);
      game.events.push({ type: 'charging', x: b!.at, y: b!.gap });
    }
    for (const b of this.beams) {
      if (b.warn > 0) {
        b.warn -= game.rate;
        continue;
      }
      b.at += b.way * speed * pace * game.rate;
      for (const o of game.bodies) {
        const [across, along] = b.upright ? [o.x, o.y] : [o.y, o.x];
        const inGap = Math.abs(along - b.gap) < gap / 2 - PLAYER.radius / 2;
        if (!inGap && Math.abs(across - b.at) < width + PLAYER.radius - 3 && game.player.invuln === 0) {
          game.hurtPlayer('laser', 0);
        }
      }
    }
    this.beams = this.beams.filter((b) => b.at >= 0 && b.at <= (b.upright ? ARENA.w : ARENA.h));
  }

  override smashed(): void {
    this.smashedSoFar++;
  }
  override killed(g: Ghost): void {
    if (g.role === 'self' || g.role === 'titan') this.smashedSoFar++;
  }

  override state(): number[] {
    return [this.wait, this.smashedSoFar, ...this.beams.flatMap((b) => [b.at, b.gap, b.warn])];
  }
}

export class Lava extends Twist {
  readonly id: TwistId = 'lava';
  static readonly cols = ARENA.w / TWIST.lava.tile;
  static readonly rows = ARENA.h / TWIST.lava.tile;
  /** Per tile, row by row. 0: safe. Above 0: ticks until it burns. Below 0: burning. */
  readonly tiles = new Float64Array(Lava.cols * Lava.rows);
  private wait: number = TWIST.lava.first;
  private lit = 0;

  private tileAt(x: number, y: number): number {
    const { tile } = TWIST.lava;
    const col = clamp(Math.floor(x / tile), 0, Lava.cols - 1);
    return clamp(Math.floor(y / tile), 0, Lava.rows - 1) * Lava.cols + col;
  }

  override step(): void {
    const { game, tiles } = this;
    const { every, warn, most, atCores } = TWIST.lava;
    this.wait -= game.rate * game.difficulty.enemyPace;
    if (this.wait <= 0 && this.lit < tiles.length * most) {
      this.wait = every;
      // Sometimes the ground under a core goes, so you have to hurry.
      const core = game.rng.next() < atCores ? game.cores[Math.floor(game.rng.next() * game.cores.length)] : null;
      let t = core ? this.tileAt(core.x, core.y) : -1;
      for (let i = 0; i < 12 && (t < 0 || tiles[t] !== 0); i++) t = Math.floor(game.rng.next() * tiles.length);
      if (tiles[t] === 0) {
        tiles[t] = warn;
        this.lit++;
      }
    }
    for (let t = 0; t < tiles.length; t++) {
      if (tiles[t]! <= 0) continue;
      tiles[t] = tiles[t]! - game.rate;
      if (tiles[t]! > 0) continue;
      tiles[t] = -1;
      for (const c of [...game.cores]) if (this.tileAt(c.x, c.y) === t) game.loseCore(c);
    }
    if (game.player.invuln === 0 && game.bodies.some((b) => this.burns(b.x, b.y))) game.hurtPlayer('lava', 0);
  }

  /** soon: or about to, within so many ticks. */
  burns(x: number, y: number, soon = 0): boolean {
    const left = this.tiles[this.tileAt(x, y)]!;
    return left < 0 || (left > 0 && left < soon);
  }

  /** On ground that is still safe, and not about to go. */
  override coreSpot(): [number, number] | null {
    const { rng } = this.game;
    const m = CORE.wallMargin;
    for (let i = 0; i < 20; i++) {
      const x = rng.range(m, ARENA.w - m);
      const y = rng.range(m, ARENA.h - m);
      if (this.tiles[this.tileAt(x, y)] === 0) return [x, y];
    }
    return null;
  }

  override state(): number[] {
    return [this.wait, this.lit, ...this.tiles];
  }
}

export class BlackHole extends Twist {
  readonly id: TwistId = 'hole';
  readonly x = ARENA.w / 2;
  readonly y = ARENA.h / 2;
  ring: number = TWIST.hole.ring;

  /** How fast it pulls you, in pixels per tick. At the ring, exactly as fast as you fly. */
  pullAt(distance2: number): number {
    const { mouth, strongest } = TWIST.hole;
    const outside = distance2 > this.ring * this.ring;
    // Squares only: roots are not the same in every browser.
    const near = (this.ring * this.ring - distance2) / (this.ring * this.ring - mouth * mouth);
    const share = outside ? (this.ring * this.ring) / distance2 : 1 + (strongest - 1) * near;
    return PLAYER.speed * (outside ? share * share : share);
  }

  override drag(p: Player): void {
    const pull = this.pullAt(dist2(p.x, p.y, this.x, this.y)) * this.game.rate;
    const a = aimAlong(this.x - p.x, this.y - p.y);
    p.x += cosAim(a) * pull;
    p.y += sinAim(a) * pull;
  }

  override step(): void {
    const { game } = this;
    const { mouth, bullets, enemies, orbit, sinks, grows, most, safeFor } = TWIST.hole;
    const p = game.player;
    if (touching(this.x, this.y, mouth, p.x, p.y, 0) && game.boss?.defeated !== true) {
      const { x: fromX, y: fromY } = p;
      game.hurtPlayer('hole', 0);
      [p.x, p.y] = game.safestSpawn();
      p.pushX = p.pushY = p.dashTicks = 0;
      p.invuln = Math.max(p.invuln, safeFor);
      game.events.push({ type: 'swap', x: p.x, y: p.y, fromX, fromY });
    }
    for (const b of game.bullets) {
      const d2 = Math.max(900, dist2(b.x, b.y, this.x, this.y));
      const a = aimAlong(this.x - b.x, this.y - b.y);
      const pull = ((bullets * 100) / d2) * (b.hostile ? game.rate : game.ownRate);
      b.vx += cosAim(a) * pull;
      b.vy += sinAim(a) * pull;
      b.aim = aimAlong(b.vx, b.vy);
    }
    game.bullets = game.bullets.filter((b) => !touching(b.x, b.y, 0, this.x, this.y, mouth));
    for (const g of game.ghosts) {
      if (!g.alive || g.role !== 'npc') continue;
      const a = aimAlong(this.x - g.x, this.y - g.y);
      const pull = this.pullAt(dist2(g.x, g.y, this.x, this.y)) * enemies * game.rate;
      g.x += cosAim(a) * pull;
      g.y += sinAim(a) * pull;
    }
    for (const c of [...game.cores]) {
      const a = aimAlong(c.x - this.x, c.y - this.y);
      c.x += (cosAim(a + AIM_STEPS / 4) * orbit - cosAim(a) * sinks) * game.rate;
      c.y += (sinAim(a + AIM_STEPS / 4) * orbit - sinAim(a) * sinks) * game.rate;
      // Some start so far out that their way around would lead through a wall.
      c.x = clamp(c.x, CORE.wallMargin, ARENA.w - CORE.wallMargin);
      c.y = clamp(c.y, CORE.wallMargin, ARENA.h - CORE.wallMargin);
      if (!touching(c.x, c.y, 0, this.x, this.y, mouth + 8)) continue;
      this.ring = Math.min(most, this.ring + grows);
      game.loseCore(c);
    }
  }

  override coreSpot(): [number, number] {
    const { rng } = this.game;
    const [near, far] = TWIST.hole.cores;
    const a = Math.floor(rng.next() * AIM_STEPS);
    const d = rng.range(near, far);
    return [this.x + cosAim(a) * d, this.y + sinAim(a) * d];
  }

  override avoids(x: number, y: number): boolean {
    return touching(x, y, 0, this.x, this.y, TWIST.hole.most + 30);
  }
  override state(): number[] {
    return [this.ring];
  }
}

export class DoubleBounce extends Twist {
  readonly id: TwistId = 'bounce';
  override begin(): void {
    this.game.laws.bounces = TWIST.bounce.times;
  }
}

/** Where the gap in a core's spikes points. */
export const gapAim = (core: Core, tick: number): number =>
  (Math.floor(core.x * 7 + core.y * 3) + (tick - core.bornTick) * TWIST.noGuns.spin) & (AIM_STEPS - 1);
