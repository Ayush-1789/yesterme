import { ARENA, PLAYER } from '../config/balance';
import { OWNER } from '../config/enemies';
import { SURPRISE, SURPRISE_IDS, type SurpriseId } from '../config/surprises';
import type { Core, Game, Ghost } from './game';
import { AIM_STEPS, dist2, touching, type Rng } from './math';
import { Rule } from './twist';

/** About to land. */
export interface Meteor {
  x: number;
  y: number;
  left: number;
}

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
  private wait = 0;
  private last: SurpriseId | null = null;
  private until = 0;
  private count = 0;

  constructor(game: Game, private readonly rng: Rng) {
    super(game);
    const { chance, first, again } = SURPRISE;
    if (!game.mode.timed) this.wait = this.between(again);
    else this.wait = rng.next() < chance ? this.between(first) : Infinity;
  }

  private between([least, most]: readonly [number, number]): number {
    return Math.round(this.rng.range(least, most));
  }

  override step(): void {
    const { game } = this;
    this.fall();
    if (!this.kind) {
      this.wait -= game.rate;
      if (this.wait <= 0) this.start(this.pick());
      return;
    }
    this.left -= game.rate;
    if (this.kind === 'meteors') this.drop();
    if (this.kind === 'bounty' && !this.marked?.alive) this.end();
    else if (this.kind === 'rush' && !game.cores.some((c) => c.extra)) this.end();
    else if (this.left <= 0) this.end();
  }

  /** Never the same twice in a row, and no bounty without anyone to put it on. */
  private pick(): SurpriseId {
    const open = SURPRISE_IDS.filter((id) => id !== this.last && (id !== 'bounty' || this.wanted().length > 0));
    return open[Math.floor(this.rng.next() * open.length)]!;
  }

  private wanted(): Ghost[] {
    return this.game.ghosts.filter((g) => g.alive && g.ally === 0 && !g.shielded && !g.npc?.small && g.role !== 'double');
  }

  start(kind: SurpriseId): void {
    const { game } = this;
    this.kind = this.last = kind;
    this.left = SURPRISE[kind].lasts;
    let [x, y] = [ARENA.w / 2, ARENA.h / 2];
    if (kind === 'meteors') this.until = this.count = 0;
    if (kind === 'rush') this.scatterCores();
    if (kind === 'bounty') {
      const all = this.wanted();
      this.marked = all[Math.floor(this.rng.next() * all.length)] ?? null;
      if (this.marked) ({ x, y } = this.marked);
    }
    game.events.push({ type: 'surprise', kind, x, y });
  }

  private end(): void {
    const { game, kind } = this;
    if (kind === 'rush') for (const c of game.cores.filter((o) => o.extra)) this.burst(c);
    if (kind === 'bounty' && this.marked?.alive) {
      const { bullets, range } = SURPRISE.bounty;
      this.ring(this.marked.x, this.marked.y, bullets, range, this.marked.round);
    }
    this.kind = this.marked = null;
    this.wait = game.mode.timed ? Infinity : this.between(SURPRISE.again);
  }

  private ring(x: number, y: number, bullets: number, range: number, owner: number): void {
    const turn = Math.floor(this.rng.next() * AIM_STEPS);
    for (let i = 0; i < bullets; i++) {
      this.game.addBullet(x, y, (turn + Math.floor((i * AIM_STEPS) / bullets)) & (AIM_STEPS - 1), { hostile: true, owner, range });
    }
    this.game.events.push({ type: 'shot', x, y, aim: 0, hostile: true });
  }

  private burst(c: Core): void {
    const { bullets, range } = SURPRISE.rush;
    this.game.cores = this.game.cores.filter((o) => o !== c);
    this.game.events.push({ type: 'coreBurst', x: c.x, y: c.y });
    this.ring(c.x, c.y, bullets, range, OWNER.surprise);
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
      if (p.invuln === 0 && touching(x, y, radius, p.x, p.y, PLAYER.radius)) game.hurtPlayer('meteor', 0);
      for (const g of [...game.ghosts]) {
        if (game.canHurt(g) && touching(x, y, radius, g.x, g.y, g.radius)) game.damageGhost(g, damage);
      }
      // Nobody gets a core that a meteor hits.
      for (const c of [...game.cores]) if (touching(x, y, radius, c.x, c.y, 0)) game.loseCore(c);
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
      this.wait, this.left, this.kind?.length ?? 0, this.until, this.count, this.marked?.round ?? 0, this.rng.state,
      ...this.meteors.flatMap((m) => [m.x, m.y, m.left]),
    ];
  }
}
