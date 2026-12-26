import { ARENAS, isArena } from '../config/arenas';
import { TITANS, isTitan } from '../config/bosses';
import { ENEMIES, type Threat } from '../config/enemies';
import { css, ghostColor } from '../render/looks';
import type { Game } from '../sim/game';
import { make, svg } from './dom';
import { arenaIcon, enemyIcon, titanIcon } from './modeCards';

/** Everyone you are about to face, and where. */
export function threatsOf(game: Game): Threat[] {
  const crowd = Object.keys(game.crowd?.kinds ?? {}) as Threat[];
  if (game.boss) crowd.unshift(game.boss.titan?.id ?? 'boss');
  else if (game.ghosts.some((g) => g.role === 'ghost')) crowd.unshift('ghost');
  if (game.arena) crowd.unshift(game.arena.id);
  return crowd;
}

const SHIP = 'M17 0L-12 -12L-6 0L-12 12Z';

function describe(id: Threat): { name: string; help: string; icon: SVGSVGElement; color?: string } {
  if (id === 'ghost') {
    return {
      name: 'Your ghost', color: css(ghostColor(1)), icon: svg('-20 -20 40 40', SHIP, 'enemy'),
      help: 'Flies a round you played before, shots and all. Its number says which one.',
    };
  }
  if (id === 'boss') {
    return {
      name: 'The boss', color: '#ff6b78', icon: svg('-20 -20 40 40', 'M18 0L9 6L6 16L0 9L-10 14L-9 4L-18 0L-9 -4L-10 -14L0 -9L6 -16L9 -6ZM4 0L0 4L-4 0L0 -4Z', 'enemy'),
      help: 'Your past selves circle a heart, and now they aim at you. Break them all, then the heart.',
    };
  }
  if (isTitan(id)) return { name: TITANS[id].name, help: TITANS[id].help, icon: titanIcon(id) };
  if (isArena(id)) return { name: ARENAS[id].name, help: `${ARENAS[id].help} Score ×${ARENAS[id].pay}.`, icon: arenaIcon(id) };
  return { name: ENEMIES[id].name, help: ENEMIES[id].help, icon: enemyIcon(id) };
}

/** What a screen with these on it is about. */
export function meetTitle(ids: readonly Threat[]): string {
  if (ids.some(isArena)) return ids.length > 1 ? 'New arena, new enemies' : 'New arena';
  if (ids.some((id) => id === 'boss' || isTitan(id))) return 'New boss';
  return ids.length > 1 ? 'New enemies' : 'New enemy';
}

/** A box for each enemy you have not met yet. */
export const meetCards = (ids: readonly Threat[]): HTMLElement =>
  make('ul', `meet n${ids.length}`, ...ids.map((id) => {
    const { name, help, icon, color } = describe(id);
    if (color) icon.style.color = color;
    return make('li', '', icon, make('strong', '', name), make('span', '', help));
  }));
