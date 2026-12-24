import { BULLET } from '../config/balance';
import type { Game, Ghost } from '../sim/game';
import { aimOf } from './touch';

/** How a ghost moves right now, in pixels per tick. Its recording says where it goes next. */
function velocity(game: Game, g: Ghost): [number, number] {
  const t = g.track;
  if (g.role !== 'ghost' || !t) return [0, 0];
  const now = Math.min(Math.floor(game.ghostTime), t.x.length - 2);
  return [(t.x[now + 1]! - t.x[now]!) * game.rate, (t.y[now + 1]! - t.y[now]!) * game.rate];
}

/**
 * For thumbs: the direction to the nearest thing worth shooting, or null if there is
 * nothing. It aims slightly ahead of moving ghosts. This only picks an aim, just as a
 * hand on a mouse would, so replays need to know nothing about it.
 */
export function autoAim(game: Game): number | null {
  const p = game.player;
  let nearest = Infinity;
  let aim: number | null = null;
  const consider = (x: number, y: number, vx: number, vy: number) => {
    const distance = Math.hypot(x - p.x, y - p.y);
    if (distance >= nearest) return;
    nearest = distance;
    const ticks = Math.min(distance, BULLET.range) / BULLET.speed;
    aim = aimOf(x + vx * ticks - p.x, y + vy * ticks - p.y);
  };
  for (const g of game.ghosts) {
    if (g.alive && !g.shielded && !g.dashing) consider(g.x, g.y, ...velocity(game, g));
  }
  for (const c of game.cores) consider(c.x, c.y, 0, 0);
  return aim;
}
