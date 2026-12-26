import { ARENAS, isArena } from '../config/arenas';
import { TITANS, isTitan } from '../config/bosses';
import { ENEMIES, type Threat } from '../config/enemies';
import type { ShipId } from '../config/ships';
import { BOSS_ICON, ghostColor } from '../render/looks';
import type { Game } from '../sim/game';
import { icon, make } from './dom';
import { arenaIcon, enemyIcon, shipIcon, titanIcon } from './modeCards';

/** Everyone you are about to face, and where. */
export function threatsOf(game: Game): Threat[] {
  const crowd = Object.keys(game.crowd?.kinds ?? {}) as Threat[];
  if (game.boss) crowd.unshift(game.boss.titan?.id ?? 'boss');
  else if (game.ghosts.some((g) => g.role === 'ghost')) crowd.unshift('ghost');
  if (game.arena) crowd.unshift(game.arena.id);
  return crowd;
}

const bossIcon = (): SVGSVGElement => {
  const picture = icon(BOSS_ICON, 'enemy');
  picture.style.color = '#ff6b78';
  return picture;
};

function describe(id: Threat, ship: ShipId): { name: string; help: string; icon: SVGSVGElement } {
  if (id === 'ghost') {
    return {
      name: 'Your ghost', icon: shipIcon(ship, ghostColor(1)),
      help: 'Flies a round you played before, shots and all. Its number says which one.',
    };
  }
  if (id === 'boss') {
    return {
      name: 'The boss', icon: bossIcon(),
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
export const meetCards = (ids: readonly Threat[], ship: ShipId): HTMLElement =>
  make('ul', `meet n${ids.length}`, ...ids.map((id) => {
    const { name, help, icon } = describe(id, ship);
    return make('li', '', icon, make('strong', '', name), make('span', '', help));
  }));
