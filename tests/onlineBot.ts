import { ARENA, BULLET } from '../src/config/balance';
import { BTN, packCommand, withSlot } from '../src/sim/command';
import { createFight } from '../src/sim/online';
import { Boss } from '../src/sim/online/boss';
import type { Fight, Plan } from '../src/sim/online/fight';
import { Heist } from '../src/sim/online/heist';
import { Possession } from '../src/sim/online/possession';
import { Rng, aimAlong } from '../src/sim/math';

interface Spot {
  x: number;
  y: number;
}

/** Plays like somebody who gets the idea but is no expert: aims loosely and reacts late. */
export class Bot {
  private readonly rng: Rng;
  private way = 1;
  private off = 0;
  private buttons = 0;
  private aim = 0;

  constructor(readonly seat: number, seed: number) {
    this.rng = new Rng(seed * 31 + seat);
  }

  command(f: Fight): number {
    if (f.phase === 'pick') return withSlot(0, f.left < 600 ? 1 + Math.floor(this.rng.next() * 3) : 0);
    if (f.phase !== 'play') return packCommand(0, this.aim);
    if (this.rng.next() < 0.02) this.way = -this.way;
    if (this.rng.next() < 0.1) this.off = (this.rng.next() - 0.5) * 130;
    // Decides ten times a second.
    if (f.tick % 6 === this.seat) {
      if (f instanceof Boss && f.boss === this.seat) return this.boss(f);
      if (f instanceof Possession && f.souls[this.seat]!.state === 'ghost') this.ghost(f);
      else this.ship(f);
    } else this.buttons &= ~BTN.dash;
    return packCommand(this.buttons, this.aim);
  }

  private to(from: Spot, x: number, y: number): number {
    return (x > from.x + 12 ? BTN.right : x < from.x - 12 ? BTN.left : 0) | (y > from.y + 12 ? BTN.down : y < from.y - 12 ? BTN.up : 0);
  }

  private nearest(f: Fight): Spot & { d: number } | null {
    const own = f.ships[this.seat]!;
    let best: (Spot & { d: number }) | null = null;
    for (const t of f.targets(this.seat)) {
      const d = Math.hypot(t.x - own.x, t.y - own.y);
      if (d < (best?.d ?? Infinity)) best = { x: t.x + t.vx * (d / BULLET.speed), y: t.y + t.vy * (d / BULLET.speed), d };
    }
    return best;
  }

  private ship(f: Fight): void {
    const own = f.ships[this.seat]!;
    const foe = this.nearest(f);
    let goal: Spot = { x: ARENA.w / 2, y: ARENA.h / 2 };
    let dash = false;
    if (foe) {
      this.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y) + Math.round(this.off);
      // Circles at a distance.
      const [dx, dy] = [(own.x - foe.x) / foe.d, (own.y - foe.y) / foe.d];
      goal = { x: foe.x + (dx - dy * this.way * 0.8) * 260, y: foe.y + (dy + dx * this.way * 0.8) * 260 };
      dash = f.shots.some((s) => s.side !== own.side && Math.hypot(s.x + s.vx * 8 - own.x, s.y + s.vy * 8 - own.y) < 30) && this.rng.next() < 0.35;
    }
    if (f instanceof Possession) {
      const { x, y } = f.edge;
      if (Math.abs(own.x - ARENA.w / 2) > x - 50 || Math.abs(own.y - ARENA.h / 2) > y - 50) goal = { x: ARENA.w / 2, y: ARENA.h / 2 };
    }
    if (f instanceof Heist) {
      const home = Heist.vault(own.side);
      const theirs = Heist.vault(1 - own.side);
      const cores = [...f.cores].sort((a, b) => Math.hypot(a.x - own.x, a.y - own.y) - Math.hypot(b.x - own.x, b.y - own.y));
      const raider = this.seat >= 2;
      if (own.load >= (raider ? 3 : 2)) goal = home;
      else if (raider && f.vaults[1 - own.side]) goal = theirs;
      else goal = cores[0] ?? home;
    }
    if (f instanceof Boss) {
      const down = f.hunters.find((s) => !s.in && !s.gone);
      const boss = f.ships[f.boss]!;
      if (down && Math.hypot(down.x - boss.x, down.y - boss.y) > 130) goal = down;
      const act = f.act;
      if (act && (act.id === 'hole' || act.id === 'cage') && Math.hypot(act.x - own.x, act.y - own.y) < 300) dash = this.rng.next() < 0.3;
      if (f.hole && Math.hypot(f.hole.x - own.x, f.hole.y - own.y) < 300) {
        goal = { x: 2 * own.x - f.hole.x, y: 2 * own.y - f.hole.y };
        dash = true;
      }
    }
    this.buttons = this.to(own, goal.x, goal.y) | (foe && foe.d < 420 ? BTN.fire : 0) | (dash ? BTN.dash : 0);
  }

  private ghost(f: Possession): void {
    const own = f.ships[this.seat]!;
    const soul = f.souls[this.seat]!;
    const foe = this.nearest(f);
    if (foe) this.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y) + Math.round(this.off / 2);
    if (soul.holds >= 0) {
      const body = f.bodies.find((b) => b.id === soul.holds)!;
      const close = !!foe && foe.d < (body.kind === 'chaser' ? 150 : 900);
      this.buttons = (foe && body.kind === 'chaser' ? this.to(own, foe.x, foe.y) : 0) | (close ? BTN.fire : 0);
      return;
    }
    const free = f.bodies.filter((b) => b.seat < 0 && b.wait === 0)
      .sort((a, b) => Math.hypot(a.x - own.x, a.y - own.y) - Math.hypot(b.x - own.x, b.y - own.y));
    const goal = free[0];
    this.buttons = goal ? this.to(own, goal.x, goal.y) | (f.within(this.seat) && soul.wait === 0 ? BTN.fire : 0) : 0;
  }

  private boss(f: Boss): number {
    const own = f.ships[this.seat]!;
    const foe = this.nearest(f);
    if (!foe) return 0;
    this.aim = aimAlong(foe.x - own.x || 1, foe.y - own.y);
    this.buttons = foe.d > 200 ? this.to(own, foe.x, foe.y) : 0;
    if (f.act || f.recover > 0 || this.rng.next() < 0.6) return packCommand(this.buttons, this.aim);
    const choice = Math.floor(this.rng.next() * 6);
    if (f.past === 'ready') return packCommand(this.buttons | BTN.ultimate, this.aim);
    // The gap goes away from whoever is near.
    if (choice === 0) return packCommand(this.buttons | BTN.fire, this.aim + 512);
    if (choice === 1) return packCommand(this.buttons | BTN.dash, this.aim);
    return withSlot(packCommand(this.buttons, this.aim), 1 + (choice % 3));
  }
}

/** Plays a whole match. watch: sees every tick. */
export function playMatch(plan: Plan, watch: (f: Fight) => void = () => {}, most = 60 * 60 * 12): Fight {
  const f = createFight(plan);
  const bots = plan.sides.map((_, seat) => new Bot(seat, plan.seed));
  while (f.phase !== 'over' && f.tick < most) {
    f.step(bots.map((b) => b.command(f)));
    watch(f);
  }
  return f;
}
