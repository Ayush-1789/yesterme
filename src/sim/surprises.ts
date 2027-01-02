import { ARENA, CORE, PLAYER } from '../config/balance';
import { OWNER } from '../config/enemies';
import { SURPRISE, SURPRISES, SURPRISE_IDS, type SurpriseId } from '../config/surprises';
import { summon } from './enemies';
import type { Bullet, Core, Game, Ghost, Player } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, touching, turnAim, type Rng } from './math';
import { Rule } from './twist';

/** About to land. */
export interface Meteor {
  x: number;
  y: number;
  left: number;
}

/** The four ways everything can fall. */
const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/**
 * What happens in the middle of a round without being asked for. It has dice of its own, so that
 * everything else in the round comes out the same with or without it.
 */
export class Surprises extends Rule {
  kind: SurpriseId | null = null;
  /** Ticks left of it. */
  left = 0;
  meteors: Meteor[] = [];
  /** The one with a price on its head. */
  marked: Ghost | null = null;
  /** Which of WAYS everything falls. */
  private way = 0;
  /** Ticks left of a lightning flash. */
  flash = 0;
  /** What comes next, and in how many ticks. */
  private next: SurpriseId | null = null;
  private wait = Infinity;
  private until = 0;
  private count = 0;
  /** Ghosts on their way back to their paths. */
  private astray = new Set<Ghost>();
  private lastShot = new Map<Ghost, number>();

  constructor(game: Game, private readonly rng: Rng) {
    super(game);
    if (rng.next() < SURPRISE.chance) this.plan();
  }

  private between([least, most]: readonly [number, number]): number {
    return Math.round(this.rng.range(least, most));
  }

  /** One that suits the round, and as long as there is one, one that this run has not had yet. */
  private plan(not: SurpriseId | null = null): void {
    const { game, rng } = this;
    const open = SURPRISE_IDS.filter((id) => id !== not && !game.twists.some((t) => SURPRISES[id].clashes.includes(t.id)));
    const fresh = open.filter((id) => !game.surprised.includes(id));
    const from = fresh.length > 0 ? fresh : open;
    this.next = from[Math.floor(rng.next() * from.length)] ?? null;
    this.wait = this.next ? Math.max(1, this.between(this.next === 'rage' ? SURPRISE.rage.first : SURPRISE.first) - game.tick) : Infinity;
  }

  override step(): void {
    const { game } = this;
    this.fall();
    this.burstFakes();
    if (!this.kind) {
      this.wait -= game.rate;
      if (this.wait > 0 || !this.next) return;
      const nobody = (this.next === 'bounty' && this.wanted().length === 0) || (this.next === 'rage' && !game.crowd && this.angry().length === 0);
      if (nobody) this.plan(this.next);
      else this.start(this.next);
      return;
    }
    const before = this.left;
    this.left -= game.rate;
    if (this.kind === 'meteors') this.drop();
    if (this.kind === 'gravity') this.pull(before);
    if (this.kind === 'storm') this.thunder();
    if (this.kind === 'bounty' && !this.marked?.alive) this.end();
    else if (this.kind === 'rush' && !game.cores.some((c) => c.extra)) this.end();
    else if (this.left <= 0) this.end();
  }

  private wanted(): Ghost[] {
    return this.game.ghosts.filter((g) => g.alive && g.ally === 0 && !g.shielded && !g.npc?.small && g.role !== 'double');
  }

  start(kind: SurpriseId): void {
    const { game } = this;
    this.kind = kind;
    this.left = SURPRISE[kind].lasts;
    game.surprised.push(kind);
    let [x, y] = [ARENA.w / 2, ARENA.h / 2];
    if (kind === 'meteors') this.until = this.count = 0;
    if (kind === 'rush') this.scatterCores();
    if (kind === 'gravity') this.way = Math.floor(this.rng.next() * WAYS.length);
    if (kind === 'storm') this.until = 0;
    if (kind === 'rage') summon(game, SURPRISE.rage.joins);
    if (kind === 'fakes') for (const c of [...game.cores]) this.addFake(c);
    if (kind === 'bounty') {
      const all = this.wanted();
      this.marked = all[Math.floor(this.rng.next() * all.length)] ?? null;
      if (this.marked) ({ x, y } = this.marked);
    }
    game.events.push({ type: 'surprise', kind, x, y });
  }

  private end(): void {
    const { game, kind } = this;
    if (kind === 'rush') for (const c of game.cores.filter((o) => o.extra)) this.burst(c, SURPRISE.rush, OWNER.surprise);
    if (kind === 'bounty' && this.marked?.alive && this.marked.ally === 0) {
      const { bullets, range } = SURPRISE.bounty;
      this.ring(this.marked.x, this.marked.y, bullets, range, this.marked.round);
    }
    if (kind === 'rage') this.astray = new Set(this.angry());
    // Whichever has been hit still goes off.
    if (kind === 'fakes') game.cores = game.cores.filter((c) => c.fake === undefined || c.fake < Infinity);
    this.kind = this.marked = this.next = null;
    this.flash = 0;
    this.wait = Infinity;
  }

  private ring(x: number, y: number, bullets: number, range: number, owner: number): void {
    const turn = Math.floor(this.rng.next() * AIM_STEPS);
    for (let i = 0; i < bullets; i++) {
      this.game.addBullet(x, y, (turn + Math.floor((i * AIM_STEPS) / bullets)) & (AIM_STEPS - 1), { hostile: true, owner, range });
    }
    this.game.events.push({ type: 'shot', x, y, aim: 0, hostile: true });
  }

  private burst(c: Core, { bullets, range }: { bullets: number; range: number }, owner: number): void {
    this.game.cores = this.game.cores.filter((o) => o !== c);
    this.game.events.push({ type: 'coreBurst', x: c.x, y: c.y, fake: c.fake !== undefined });
    this.ring(c.x, c.y, bullets, range, owner);
  }

  private scatterCores(): void {
    const { game, rng } = this;
    const { cores, hp, fromYou, wallMargin: m } = SURPRISE.rush;
    const { x0, y0, x1, y1 } = game.field;
    for (let i = 0, tries = 0; i < cores && tries < 80; tries++) {
      const [x, y] = [rng.range(x0 + m, x1 - m), rng.range(y0 + m, y1 - m)];
      const free = dist2(x, y, game.player.x, game.player.y) > fromYou * fromYou && !game.avoids(x, y)
        && game.rules.every((t) => t.coreFits(x, y)) && game.cores.every((c) => dist2(x, y, c.x, c.y) > 70 * 70);
      if (!free) continue;
      game.cores.push({ x, y, hp, bornTick: game.tick, bladeReady: 0, extra: true });
      i++;
    }
  }

  /** Every few of them come down right where you are. */
  private drop(): void {
    const { every, fuse, radius, atYou } = SURPRISE.meteors;
    this.until -= this.game.rate;
    if (this.until > 0 || this.left < fuse) return;
    this.until += every;
    const { x0, y0, x1, y1 } = this.game.field;
    const { x, y } = this.game.player;
    const spot = this.count++ % atYou === 0 ? { x, y }
      : { x: this.rng.range(x0 + radius / 2, x1 - radius / 2), y: this.rng.range(y0 + radius / 2, y1 - radius / 2) };
    this.meteors.push({ ...spot, left: fuse });
  }

  private fall(): void {
    const { game } = this;
    const { radius, damage } = SURPRISE.meteors;
    const landed: Meteor[] = [];
    this.meteors = this.meteors.filter((m) => {
      m.left -= game.rate;
      if (m.left <= 0) landed.push(m);
      return m.left > 0;
    });
    for (const { x, y } of landed) {
      game.events.push({ type: 'explosion', x, y, radius, hostile: true });
      const { player: p } = game;
      if (p.invuln === 0 && game.bodies.some((o) => touching(x, y, radius, o.x, o.y, PLAYER.radius))) game.hurtPlayer('meteor', 0);
      for (const g of [...game.ghosts]) {
        if (game.canHurt(g) && touching(x, y, radius, g.x, g.y, g.radius)) game.damageGhost(g, damage);
      }
      // Nobody gets a core that a meteor hits.
      for (const c of [...game.cores]) if (touching(x, y, radius, c.x, c.y, 0)) game.loseCore(c);
    }
  }

  /** Where everything falls or is about to, and whether it does already. Null: it does not. */
  get gravity(): { x: number; y: number; pulls: boolean; ahead: number } | null {
    if (this.kind !== 'gravity') return null;
    const { lasts, warn } = SURPRISE.gravity;
    const half = lasts / 2;
    // Both halves start with a warning.
    const second = this.left <= half;
    const into = second ? half - this.left : lasts - this.left;
    const [x, y] = WAYS[(this.way + (second ? 2 : 0)) % WAYS.length]!;
    return { x, y, pulls: into >= warn, ahead: Math.min(1, into / warn) };
  }

  private pull(before: number): void {
    const { game } = this;
    const half = SURPRISE.gravity.lasts / 2;
    if (before > half && this.left <= half) game.events.push({ type: 'flip', x: ARENA.w / 2, y: ARENA.h / 2 });
    const g = this.gravity;
    if (!g?.pulls) return;
    const { enemies, cores, coreGap } = SURPRISE.gravity;
    for (const o of game.ghosts) {
      if (!o.alive || o.flying || o.shielded) continue;
      // One on a path leans away from it.
      if (o.npc || o.role === 'double') {
        o.x = clamp(o.x + g.x * enemies * game.rate, o.radius, ARENA.w - o.radius);
        o.y = clamp(o.y + g.y * enemies * game.rate, o.radius, ARENA.h - o.radius);
      } else {
        o.offX += g.x * enemies * 3 * game.rate;
        o.offY += g.y * enemies * 3 * game.rate;
      }
    }
    const m = CORE.wallMargin;
    for (const c of game.cores) {
      const x = clamp(c.x + g.x * cores * game.rate, m, ARENA.w - m);
      const y = clamp(c.y + g.y * cores * game.rate, m, ARENA.h - m);
      // They come to rest side by side, not in a heap.
      const taken = game.cores.some((o) => o !== c && (o.x - c.x) * g.x + (o.y - c.y) * g.y > 0 && dist2(x, y, o.x, o.y) < coreGap * coreGap);
      if (!taken && game.rules.every((t) => t.coreFits(x, y))) [c.x, c.y] = [x, y];
    }
  }

  override drag(p: Player): void {
    const g = this.gravity;
    if (!g?.pulls) return;
    p.x += g.x * SURPRISE.gravity.you * this.game.rate;
    p.y += g.y * SURPRISE.gravity.you * this.game.rate;
  }

  override meets(b: Bullet): Bullet[] {
    const { game } = this;
    const g = this.gravity;
    if (g?.pulls) {
      const more = SURPRISE.gravity.bullets * (b.hostile ? game.rate : game.ownRate);
      b.vx += g.x * more;
      b.vy += g.y * more;
      b.aim = aimAlong(b.vx, b.vy) & (AIM_STEPS - 1);
    }
    // What you shoot hits them like any other core. What is shot at you sets them off as well.
    if (b.hostile && b.owner !== OWNER.fake) {
      for (const c of game.cores) {
        if (c.fake === Infinity && touching(b.x, b.y, b.radius, c.x, c.y, CORE.radius)) this.setOff(c);
      }
    }
    return [];
  }

  /** The sky lights up again and again, never quite in time. */
  private thunder(): void {
    const { game } = this;
    this.flash = Math.max(0, this.flash - game.rate);
    this.until -= game.rate;
    if (this.until > 0) return;
    this.until = this.between(SURPRISE.storm.every);
    this.flash = SURPRISE.storm.shows;
    game.events.push({ type: 'lightning', x: this.rng.range(80, ARENA.w - 80), y: this.rng.range(80, ARENA.h - 80) });
  }

  override sees(x: number, y: number): boolean {
    if (this.kind !== 'storm' || this.flash > 0) return true;
    const { light } = SURPRISE.storm;
    return this.game.bodies.some((b) => dist2(x, y, b.x, b.y) < light * light);
  }

  /** Whoever is or was after you. */
  private angry(): Ghost[] {
    return this.game.ghosts.filter((g) => g.alive && g.ally === 0 && g.role === 'ghost');
  }

  /** They come for you now, no longer just glowing. */
  get raging(): boolean {
    return this.kind === 'rage' && this.left <= SURPRISE.rage.lasts - SURPRISE.rage.warn;
  }

  /**
   * Flies a ghost that has left its path: at you, or back to (x, y) where it should be.
   * False if it is on its path. shoots: it wants to.
   */
  leads(g: Ghost, x: number, y: number, shoots: boolean): boolean {
    const { game } = this;
    const { rate } = game;
    const { speed, turn, apart, shotGap, back } = SURPRISE.rage;
    const home = this.astray.has(g);
    if (g.ally > 0 || (!this.raging && !home)) return false;
    const [fromX, fromY] = [g.x, g.y];
    g.dashing = false;
    if (home) {
      const step = back * rate;
      if (dist2(g.x, g.y, x, y) <= step * step * 2) {
        this.astray.delete(g);
        g.offX = g.offY = 0;
        return false;
      }
      const way = aimAlong(x - g.x, y - g.y);
      g.x += cosAim(way) * step;
      g.y += sinAim(way) * step;
    } else {
      const you = game.nearestBody(g.x, g.y);
      g.aim = turnAim(g.aim, aimAlong(you.x - g.x, you.y - g.y), Math.ceil(turn * rate));
      g.x += (cosAim(g.aim) * speed * game.difficulty.enemyPace + g.pushX) * rate;
      g.y += (sinAim(g.aim) * speed * game.difficulty.enemyPace + g.pushY) * rate;
      g.pushX *= 1 - 0.12 * rate;
      g.pushY *= 1 - 0.12 * rate;
      for (const o of game.ghosts) {
        if (o === g || !o.alive || dist2(g.x, g.y, o.x, o.y) >= apart * apart) continue;
        const away = aimAlong(g.x - o.x, g.y - o.y);
        g.x += cosAim(away) * rate;
        g.y += sinAim(away) * rate;
      }
      if (shoots && game.ghostTime - (this.lastShot.get(g) ?? -shotGap) >= shotGap) {
        this.lastShot.set(g, game.ghostTime);
        game.shoot(g, g.round);
      }
    }
    g.x = clamp(g.x, g.radius, ARENA.w - g.radius);
    g.y = clamp(g.y, g.radius, ARENA.h - g.radius);
    g.vx = g.x - fromX;
    g.vy = g.y - fromY;
    return true;
  }

  private addFake(by: Core): void {
    const { game, rng } = this;
    const { beside, most } = SURPRISE.fakes;
    if (game.cores.filter((c) => c.fake !== undefined).length >= most) return;
    const m = CORE.radius + 8;
    const { x0, y0, x1, y1 } = game.field;
    for (let i = 0; i < 12; i++) {
      const a = Math.floor(rng.next() * AIM_STEPS);
      const [x, y] = [by.x + cosAim(a) * beside, by.y + sinAim(a) * beside];
      const free = x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m && game.cores.every((c) => dist2(x, y, c.x, c.y) > 40 * 40);
      if (!free) continue;
      game.cores.push({ x, y, hp: CORE.hp, bornTick: game.tick, bladeReady: 0, extra: true, fake: Infinity });
      return;
    }
  }

  override dress(core: Core): void {
    if (this.kind === 'fakes') this.addFake(core);
  }

  /** Something has hit a fake core. */
  setOff(c: Core): void {
    if (c.fake !== Infinity) return;
    c.fake = SURPRISE.fakes.fuse;
    this.game.events.push({ type: 'mineTriggered', x: c.x, y: c.y });
  }

  private burstFakes(): void {
    for (const c of [...this.game.cores]) {
      if (c.fake === undefined || c.fake === Infinity) continue;
      c.fake -= this.game.rate;
      if (c.fake <= 0) this.burst(c, SURPRISE.fakes, OWNER.fake);
    }
  }

  override killed(g: Ghost): void {
    if (g !== this.marked) return;
    const { worth } = SURPRISE.bounty;
    this.game.award(worth);
    this.game.events.push({ type: 'bounty', x: g.x, y: g.y, worth });
  }

  override state(): number[] {
    return [
      this.wait, this.left, this.kind ? SURPRISE_IDS.indexOf(this.kind) + 1 : 0, this.next ? SURPRISE_IDS.indexOf(this.next) + 1 : 0,
      this.until, this.count, this.marked?.round ?? 0, this.way, this.flash, this.astray.size, this.rng.state,
      ...this.lastShot.values(), ...this.meteors.flatMap((m) => [m.x, m.y, m.left]),
    ];
  }
}
