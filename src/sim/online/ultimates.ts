import { ARENA, PLAYER } from '../../config/balance';
import { ULTS } from '../../config/online';
import { SHIPS, type UltimateId } from '../../config/ships';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, root, sinAim, touching } from '../math';
import type { Body, Fight, Ship } from './fight';

export const ultimateOf = (f: Fight, seat: number): UltimateId => SHIPS[f.plan.ships[seat]!].ultimate;

/** The ultimates of the four ships, as they work against other people. */
export function unleash(f: Fight, s: Ship): void {
  const kind = ultimateOf(f, s.seat);
  const { x, y, side, seat } = s;
  f.say('ult', seat, x, y, kind === 'decoy' ? 60 : ULTS[kind].radius);
  const near = (radius: number) => f.shots.filter((o) => o.side !== side && touching(o.x, o.y, o.radius, x, y, radius));
  switch (kind) {
    case 'nova': {
      const { radius, hit, boss, push } = ULTS.nova;
      const cleared = new Set(near(radius));
      f.shots = f.shots.filter((o) => !cleared.has(o));
      for (const o of f.ships) {
        if (!o.in || o.side === side || f.isHuge(o) || !touching(x, y, radius, o.x, o.y, o.radius)) continue;
        const aim = aimAlong(o.x - x || 1, o.y - y);
        o.pushX = cosAim(aim) * push;
        o.pushY = sinAim(aim) * push;
      }
      f.explode(x, y, radius, hit, side, seat, boss);
      break;
    }
    case 'decoy': {
      const { ticks, health } = ULTS.decoy;
      const moving = s.x !== s.fromX || s.y !== s.fromY;
      // act: how long it lasts. work: where it flies.
      f.body('decoy', {
        x, y, side, seat, aim: s.aim, radius: s.radius, health, act: ticks,
        work: moving ? aimAlong(s.x - s.fromX, s.y - s.fromY) : s.aim,
      });
      s.cloak = ticks;
      break;
    }
    case 'stop': {
      const { ticks, boss, radius } = ULTS.stop;
      for (const o of near(radius)) o.still = ticks;
      for (const o of f.ships) {
        // A dash gets you out of it, as out of everything else.
        if (o.in && o.side !== side && o.safe === 0 && touching(x, y, radius, o.x, o.y, o.radius)) o.still = f.isHuge(o) ? boss : ticks;
      }
      // Past selves fly by the clock and cannot wait.
      for (const b of f.bodies) if (b.solid && b.side !== side && !b.past && b.kind !== 'cage' && touching(x, y, radius, b.x, b.y, b.radius)) b.still = ticks;
      break;
    }
    case 'betrayal': {
      const { ticks, radius, health, range } = ULTS.betrayal;
      for (const o of near(radius)) {
        Object.assign(o, { side, seat, vx: -o.vx, vy: -o.vy, aim: (o.aim + AIM_STEPS / 2) & (AIM_STEPS - 1), left: Math.max(o.left, range), hit: [], still: 0 });
      }
      f.body('double', { x, y, side, seat, aim: s.aim, radius: s.radius, health, act: ticks });
    }
  }
  // Whatever it hit does not count towards the next one.
  s.charge = 0;
}

/** A fake you, or a copy that fights for you. */
export const isHelper = (b: Body): boolean => b.kind === 'decoy' || b.kind === 'double';

export function fallen(f: Fight, b: Body): void {
  f.bodies = f.bodies.filter((o) => o !== b);
  if (b.kind !== 'decoy') return;
  const { blast, hit, boss } = ULTS.decoy;
  f.explode(b.x, b.y, blast, hit, b.side, b.seat, boss);
}

export function stepHelper(f: Fight, b: Body): void {
  if (b.still > 0) {
    b.still--;
    return;
  }
  if (--b.act <= 0) {
    fallen(f, b);
    return;
  }
  const foe = nearestFoe(f, b);
  if (foe) b.aim = aimAlong(foe.x - b.x, foe.y - b.y);
  if (b.kind === 'decoy') {
    const [x, y] = [b.x + cosAim(b.work) * PLAYER.speed, b.y + sinAim(b.work) * PLAYER.speed];
    b.x = clamp(x, b.radius, ARENA.w - b.radius);
    b.y = clamp(y, b.radius, ARENA.h - b.radius);
    // Turns around at a wall.
    if (b.x !== x) b.work = AIM_STEPS / 2 - b.work;
    if (b.y !== y) b.work = -b.work;
    return;
  }
  if (!foe) return;
  const { every, speed, near } = ULTS.betrayal;
  const way = root(dist2(b.x, b.y, foe.x, foe.y)) < near ? b.aim + AIM_STEPS / 4 : b.aim;
  b.x = clamp(b.x + cosAim(way) * speed, b.radius, ARENA.w - b.radius);
  b.y = clamp(b.y + sinAim(way) * speed, b.radius, ARENA.h - b.radius);
  if (b.act % every !== 0) return;
  f.fire({ side: b.side, seat: b.seat, x: b.x, y: b.y, aim: b.aim, picks: [] }, 1, false);
  f.say('shot', -1, b.x, b.y);
}

function nearestFoe(f: Fight, b: Body): { x: number; y: number } | null {
  let found: { x: number; y: number } | null = null;
  let nearest = Infinity;
  for (const t of f.targets(b.seat)) {
    const d = dist2(b.x, b.y, t.x, t.y);
    if (d < nearest && d > 0) [found, nearest] = [t, d];
  }
  return found;
}
