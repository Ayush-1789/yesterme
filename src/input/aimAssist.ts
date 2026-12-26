import { BULLET } from '../config/balance';
import { blocksFront } from '../sim/enemies';
import type { Game } from '../sim/game';
import { AIM_STEPS } from '../sim/math';
import { aimOf } from './touch';

/** For thumbs, which are less exact than a mouse. Angles are aim steps. */
export const ASSIST = {
  /** Only a target you nearly point at counts: about 12 degrees to either side. */
  cone: 34,
  /** How much of a tiny miss it takes away. This fades to nothing at the edge of the cone. */
  pull: 0.7,
} as const;

export interface Target {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Bends an aim that is nearly right a little closer to the target. It never picks one for you:
 * an aim that is further off comes back as it was. ticksTo: how long a shot takes to fly so far.
 */
export function nudge(
  aim: number, from: { x: number; y: number }, targets: readonly Target[], reach: number, ticksTo: (distance: number) => number,
): number {
  let gap: number = ASSIST.cone;
  for (const t of targets) {
    const distance = Math.hypot(t.x - from.x, t.y - from.y);
    if (distance > reach) continue;
    const ticks = ticksTo(distance);
    const to = aimOf(t.x + t.vx * ticks - from.x, t.y + t.vy * ticks - from.y);
    const off = ((to - aim + AIM_STEPS * 1.5) % AIM_STEPS) - AIM_STEPS / 2;
    if (Math.abs(off) < Math.abs(gap)) gap = off;
  }
  const share = ASSIST.pull * (1 - Math.abs(gap) / ASSIST.cone);
  return (aim + Math.round(gap * share)) & (AIM_STEPS - 1);
}

/**
 * The same against whatever you can hurt in this game. It only changes an aim, just as a steadier
 * hand would, so replays need to know nothing about it.
 */
export function aimAssist(game: Game, aim: number): number {
  const { player: p } = game;
  const { build } = p;
  // In the dark it knows no more than you do.
  const targets: Target[] = [
    ...game.ghosts.filter((g) => game.canHurt(g) && !blocksFront(g, aimOf(g.x - p.x, g.y - p.y))),
    ...game.cores.filter((c) => c.team !== 1 && c.fake === undefined).map(({ x, y }) => ({ x, y, vx: 0, vy: 0 })),
  ].filter((t) => game.sees(t.x, t.y));
  // A beam is there at once.
  const instant = build.weapon === 'beam' && !game.hands.holding;
  return nudge(aim, p, targets, build.range, (d) => (instant ? 0 : d / (BULLET.speed * build.pace)));
}
