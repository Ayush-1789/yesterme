import { BULLET } from '../config/balance';
import { blocksFront } from '../sim/enemies';
import type { Game } from '../sim/game';
import { aimOf } from './touch';

/**
 * For thumbs: the direction to the nearest thing worth shooting, or null if there is
 * nothing. It aims slightly ahead of moving ghosts. This only picks an aim, just as a
 * hand on a mouse would, so replays need to know nothing about it.
 */
export function autoAim(game: Game): number | null {
  const p = game.player;
  let nearest = Infinity;
  let aim: number | null = null;
  /** Farther counts as farther away: a last resort. */
  const consider = (x: number, y: number, vx: number, vy: number, farther = 0) => {
    // In the dark it knows no more than you do.
    if (!game.sees(x, y)) return;
    const distance = Math.hypot(x - p.x, y - p.y) + farther;
    if (distance >= nearest) return;
    nearest = distance;
    // A beam is there at once.
    const ticks = p.build.weapon === 'beam' && !game.hands.holding ? 0 : Math.min(distance, BULLET.range) / (BULLET.speed * p.build.pace);
    aim = aimOf(x + vx * ticks - p.x, y + vy * ticks - p.y);
  };
  for (const g of game.ghosts) {
    if (!game.canHurt(g)) continue;
    const blocked = blocksFront(g, aimOf(g.x - p.x, g.y - p.y));
    consider(g.x, g.y, g.vx, g.vy, blocked ? 500 : 0);
  }
  for (const c of game.cores) if (c.team !== 1) consider(c.x, c.y, 0, 0);
  return aim;
}
