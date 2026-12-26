import { ARENA, CORE } from '../config/balance';
import { DROP, DROPS, DROP_IDS, type DropId } from '../config/drops';
import { BTN } from './command';
import { blocksFront, wearShield } from './enemies';
import type { Game } from './game';
import { AIM_STEPS, aimAlong, aimOff, dist2, touching, type Rng } from './math';

/** Lies in the arena until you fetch it or its time is up. */
export interface Drop {
  kind: DropId;
  x: number;
  y: number;
  left: number;
}

/** What it does to you, once you have it. */
export interface Power {
  kind: DropId;
  left: number;
}

/**
 * The drops of a run. They have dice of their own, so that everything else in a round comes out the
 * same with or without them.
 */
export class Drops {
  lying: Drop | null = null;
  power: Power | null = null;
  private next = 0;
  private rng!: Rng;

  constructor(private readonly game: Game) {}

  /** A new round, on a cleared floor. */
  begin(rng: Rng): void {
    this.lying = null;
    this.power = null;
    this.rng = rng;
    this.next = this.pause(this.game.boss ? DROP.boss : DROP.first);
  }

  has(kind: DropId): boolean {
    return this.power?.kind === kind;
  }

  private pause([least, most]: readonly [number, number]): number {
    return Math.round(this.rng.range(least, most));
  }

  step(cmd: number): void {
    const { game } = this;
    if (game.boss?.defeated) return;
    const { power } = this;
    if (power) {
      power.left -= game.ownRate;
      this.use(power.kind, cmd);
      if (power.left > 0) return;
      const { player: p } = game;
      this.power = null;
      p.invuln = Math.max(p.invuln, DROP.safe);
      this.next = this.pause(DROP.again);
      game.events.push({ type: 'powerOver', x: p.x, y: p.y });
      return;
    }
    const { lying } = this;
    if (!lying) {
      this.next -= game.rate;
      if (this.next <= 0) this.land();
      return;
    }
    lying.left -= game.rate;
    if (game.bodies.some((o) => touching(o.x, o.y, DROP.radius, lying.x, lying.y, 14))) {
      this.lying = null;
      this.power = { kind: lying.kind, left: DROP.lasts };
      game.events.push({ type: 'powerUp', kind: lying.kind, x: lying.x, y: lying.y });
    } else if (lying.left <= 0) {
      this.lying = null;
      this.next = this.pause(DROP.again);
    }
  }

  /** As close to trouble as it can be: that is what makes you think twice. */
  private land(): void {
    const { game, rng } = this;
    const kinds = DROP_IDS.filter((id) => !game.twists.some((t) => DROPS[id].clashes.includes(t.id)));
    if (kinds.length === 0) {
      this.next = Infinity;
      return;
    }
    const kind = kinds[Math.floor(rng.next() * kinds.length)]!;
    const { x0, y0, x1, y1 } = game.field;
    const m = DROP.wallMargin;
    const foes = game.ghosts.filter((g) => g.alive && g.ally === 0);
    let best: { x: number; y: number } | null = null;
    let nearest = Infinity;
    for (let i = 0; i < DROP.tries; i++) {
      const x = rng.range(x0 + m, x1 - m);
      const y = rng.range(y0 + m, y1 - m);
      if (dist2(x, y, game.player.x, game.player.y) < DROP.fromYou * DROP.fromYou || game.avoids(x, y)) continue;
      const danger = foes.length
        ? Math.min(...foes.map((g) => dist2(x, y, g.x, g.y)))
        : dist2(x, y, ARENA.w / 2, ARENA.h / 2);
      if (danger < nearest) [nearest, best] = [danger, { x, y }];
    }
    if (!best) {
      this.next = 30; // no room just now
      return;
    }
    this.lying = { kind, ...best, left: DROP.life };
    game.events.push({ type: 'dropped', kind, ...best });
  }

  private use(kind: DropId, cmd: number): void {
    const { game } = this;
    if (game.ownRate === 0) return;
    if (kind === 'giant') this.crush();
    else if (kind === 'flame' && cmd & BTN.fire && game.tick % DROP.flame.every === 0) this.burn();
  }

  private crush(): void {
    const { game } = this;
    const { player: p } = game;
    const { radius, damage, every } = DROP.giant;
    p.invuln = Math.max(p.invuln, 2);
    game.bullets = game.bullets.filter((b) => {
      if (!b.hostile || !touching(b.x, b.y, b.radius, p.x, p.y, radius)) return true;
      game.events.push({ type: 'blocked', x: b.x, y: b.y });
      return false;
    });
    if (game.tick % every === 0) game.damageAround(p.x, p.y, radius, Math.max(damage, p.build.damage));
  }

  private burn(): void {
    const { game } = this;
    const { player: p } = game;
    const { reach, half, damage: share } = DROP.flame;
    const damage = p.build.damage * p.build.fan * share;
    const inFire = (o: { x: number; y: number }, radius: number) =>
      touching(p.x, p.y, reach, o.x, o.y, radius)
      && (Math.abs(aimOff(p.aim, aimAlong(o.x - p.x, o.y - p.y))) <= half || touching(p.x, p.y, 30, o.x, o.y, radius));
    for (const g of [...game.ghosts]) {
      if (!game.canHurt(g) || !inFire(g, g.radius)) continue;
      const way = aimAlong(g.x - p.x, g.y - p.y) & (AIM_STEPS - 1);
      if (blocksFront(g, way)) wearShield(game, g, damage);
      else game.damageGhost(g, damage);
    }
    for (const c of [...game.cores]) if (inFire(c, CORE.radius)) game.damageCore(c, damage);
  }

  /** Everything that could make two runs differ. */
  state(): number[] {
    const { lying, power } = this;
    return [this.next, lying?.x ?? -1, lying?.y ?? -1, lying?.left ?? -1, power?.left ?? -1, (lying ?? power)?.kind.length ?? 0];
  }
}
