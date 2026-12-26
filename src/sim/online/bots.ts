import { ARENA, BULLET } from '../../config/balance';
import { ULTS } from '../../config/online';
import { BTN, packCommand, withSlot } from '../command';
import { AIM_STEPS, Rng, aimAlong, clamp, cosAim, dist2, root, sinAim, touching } from '../math';
import { Boss } from './boss';
import type { Fight, Ship } from './fight';
import { Heist } from './heist';
import type { Mind } from './mind';
import { Possession } from './possession';

interface Spot {
  x: number;
  y: number;
}
type Foe = Spot & { d: number };

/** Decides ten times a second, like somebody who gets the idea but is no expert: aims loosely and reacts late. */
const EVERY = 6;

/** What a computer player does next. Everything it knows is in the match and its mind, so all phones agree. */
export function think(f: Fight, seat: number, mind: Mind): number {
  const rng = new Rng(mind.dice);
  const cmd = new Thought(f, f.ships[seat]!, mind, rng).command();
  mind.dice = rng.state;
  return cmd;
}

const distance = (a: Spot, b: Spot): number => root(dist2(a.x, a.y, b.x, b.y));

class Thought {
  constructor(private readonly f: Fight, private readonly own: Ship, private readonly mind: Mind, private readonly rng: Rng) {}

  command(): number {
    const { f, own, mind, rng } = this;
    if (f.phase === 'pick') return withSlot(0, f.left < 600 ? 1 + Math.floor(rng.next() * 3) : 0);
    if (f.phase !== 'play') return packCommand(0, mind.aim);
    if (rng.next() < 0.02) mind.way = -mind.way;
    if (rng.next() < 0.1) mind.off = Math.round((rng.next() - 0.5) * 130);
    if (f.tick % EVERY === own.seat) {
      if (f instanceof Boss && f.boss === own.seat) return this.boss(f);
      if (f instanceof Possession && f.souls[own.seat]!.state === 'ghost') this.ghost(f);
      else this.ship();
    } else mind.buttons &= ~(BTN.dash | BTN.ultimate);
    return packCommand(mind.buttons, mind.aim);
  }

  private to(goal: Spot): number {
    const { own } = this;
    return (goal.x > own.x + 12 ? BTN.right : goal.x < own.x - 12 ? BTN.left : 0)
      | (goal.y > own.y + 12 ? BTN.down : goal.y < own.y - 12 ? BTN.up : 0);
  }

  /** Whoever is closest, a little ahead of where they are now. */
  private foe(): Foe | null {
    let best: Foe | null = null;
    for (const t of this.f.targets(this.own.seat)) {
      const d = distance(t, this.own);
      if (d < (best?.d ?? Infinity)) best = { x: t.x + t.vx * (d / BULLET.speed), y: t.y + t.vy * (d / BULLET.speed), d };
    }
    return best;
  }

  private closest<T extends Spot>(things: readonly T[]): T | undefined {
    let best: T | undefined;
    let least = Infinity;
    for (const t of things) {
      const d = distance(t, this.own);
      if (d < least) [best, least] = [t, d];
    }
    return best;
  }

  private ship(): void {
    const { f, own, mind, rng } = this;
    const foe = this.foe();
    const middle = { x: ARENA.w / 2, y: ARENA.h / 2 };
    let goal: Spot = middle;
    let dash = false;
    if (foe) {
      mind.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y) + mind.off;
      // Circles at a distance.
      const d = foe.d || 1;
      const [dx, dy] = [(own.x - foe.x) / d, (own.y - foe.y) / d];
      goal = { x: foe.x + (dx - dy * mind.way * 0.8) * 260, y: foe.y + (dy + dx * mind.way * 0.8) * 260 };
      dash = f.shots.some((s) => s.side !== own.side && touching(s.x + s.vx * 8, s.y + s.vy * 8, 30, own.x, own.y, 0)) && rng.next() < 0.35;
    }
    if (f instanceof Possession) {
      const { x, y } = f.edge;
      if (Math.abs(own.x - middle.x) > x - 50 || Math.abs(own.y - middle.y) > y - 50) goal = middle;
    } else if (f instanceof Heist) goal = this.errand(f);
    else if (f instanceof Boss) {
      const down = f.hunters.find((s) => !s.in && !s.gone);
      if (down && distance(down, f.ships[f.boss]!) > 130) goal = down;
      const { act, hole } = f;
      if (act && (act.id === 'hole' || act.id === 'cage') && distance(act, own) < 300) dash = rng.next() < 0.3;
      if (hole && distance(hole, own) < 300) {
        goal = { x: 2 * own.x - hole.x, y: 2 * own.y - hole.y };
        dash = true;
      }
    }
    // Away from the teeth in Grinder.
    if (f.scene?.id === 'grinder' && !(f instanceof Heist)) goal = { x: clamp(goal.x, 170, ARENA.w - 170), y: goal.y };
    goal = this.around(goal);
    dash ||= this.handNear() && rng.next() < 0.6;
    const power = own.charge >= ULTS.charge && !!foe && foe.d < 230 && rng.next() < 0.25;
    mind.buttons = this.to(goal) | (foe && foe.d < 420 ? BTN.fire : 0) | (dash ? BTN.dash : 0) | (power ? BTN.ultimate : 0);
  }

  /** Past a bumper that is in the way, instead of into it again and again. */
  private around(goal: Spot): Spot {
    const { f: { scene }, own } = this;
    const [dx, dy] = [goal.x - own.x, goal.y - own.y];
    const far = root(dx * dx + dy * dy) || 1;
    for (const b of scene?.bumpers ?? []) {
      const along = ((b.x - own.x) * dx + (b.y - own.y) * dy) / far;
      const across = ((b.y - own.y) * dx - (b.x - own.x) * dy) / far;
      if (along < 0 || along > Math.min(far, 170) || Math.abs(across) > b.radius + 30) continue;
      const side = across > 0 ? -1 : 1;
      const out = b.radius + 60;
      return { x: b.x - (dy / far) * out * side, y: b.y + (dx / far) * out * side };
    }
    return goal;
  }

  /** One of the hands in Clockwork is about to sweep over it. */
  private handNear(): boolean {
    const { f: { scene }, own } = this;
    const [x, y] = [own.x - ARENA.w / 2, own.y - ARENA.h / 2];
    return !!scene && scene.hands.some((h) => {
      const at = Math.floor(h.at + h.turn * scene.way * 10);
      const along = x * cosAim(at) + y * sinAim(at);
      return along > 0 && along < h.length && Math.abs(y * cosAim(at) - x * sinAim(at)) < 40;
    });
  }

  /** In a team of two, one raids and the other gathers. */
  private errand(f: Heist): Spot {
    const { own } = this;
    const home = Heist.vault(own.side);
    const raider = f.ships.some((s) => s.side === own.side && s.seat < own.seat);
    if (own.gold || own.load >= (raider ? 3 : 2)) return home;
    if (f.gold.seat < 0 && f.gold.wait <= 60 && !f.gold.banked && !(raider && f.ships.some((s) => s.seat < own.seat && s.side === own.side && s.in))) return f.gold;
    if (raider && f.vaults[1 - own.side]) return Heist.vault(1 - own.side);
    return this.closest(f.cores) ?? home;
  }

  private ghost(f: Possession): void {
    const { own, mind } = this;
    const soul = f.souls[own.seat]!;
    const foe = this.foe();
    if (foe) mind.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y) + Math.round(mind.off / 2);
    const body = f.bodies.find((b) => b.id === soul.holds);
    if (body) {
      const close = !!foe && foe.d < (body.kind === 'chaser' ? 150 : 900);
      mind.buttons = (foe && body.kind === 'chaser' ? this.to(foe) : 0) | (close ? BTN.fire : 0);
      return;
    }
    const goal = this.closest(f.bodies.filter((b) => b.seat < 0 && b.wait === 0));
    mind.buttons = goal ? this.to(goal) | (f.within(own.seat) && soul.wait === 0 ? BTN.fire : 0) : 0;
  }

  private boss(f: Boss): number {
    const { own, mind, rng } = this;
    const foe = this.foe();
    if (!foe) return packCommand(0, mind.aim);
    mind.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y);
    mind.buttons = foe.d > 200 ? this.to(foe) : 0;
    if (f.act || f.recover > 0 || rng.next() < 0.6) return packCommand(mind.buttons, mind.aim);
    if (f.past === 'ready') return packCommand(mind.buttons | BTN.ultimate, mind.aim);
    const choice = Math.floor(rng.next() * 6);
    // The gap goes away from whoever is near.
    if (choice === 0) return packCommand(mind.buttons | BTN.fire, mind.aim + AIM_STEPS / 2);
    if (choice === 1) return packCommand(mind.buttons | BTN.dash, mind.aim);
    return withSlot(packCommand(mind.buttons, mind.aim), 1 + (choice % 3));
  }
}
