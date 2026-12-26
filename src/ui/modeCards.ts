import { ARENAS, type ArenaId } from '../config/arenas';
import { TITANS, type TitanId } from '../config/bosses';
import { ENEMIES, type EnemyId } from '../config/enemies';
import type { Crowd, Mode, ModeId } from '../config/modes';
import { TWISTS, payOf, twistOf, type TwistId, type TwistPick } from '../config/twists';
import type { ShipId } from '../config/ships';
import type { IconId } from '../render/icons';
import { ARENA_ICONS, ENEMY_LOOKS, SHIP_LOOKS, TITAN_ICONS, css } from '../render/looks';
import type { Game } from '../sim/game';
import { icon, make, points } from './dom';
import { loadWallet } from './storage';
import type { Card } from './ui';

const MODE_LOOKS: Record<ModeId, { color: string; icon: IconId }> = {
  classic: { color: '#7df9ff', icon: 'two-shadows' },
  twist: { color: '#f56bff', icon: 'perspective-dice-six-faces-random' },
  obsession: { color: '#ff8f6b', icon: 'brain' },
  endless: { color: '#ffd166', icon: 'infinity' },
  rush: { color: '#ff6b78', icon: 'crowned-skull' },
};

/** best: what you have reached so far, in words. */
export function modeCard(m: Mode, best: string, action: () => void): Card {
  const { color, icon: id } = MODE_LOOKS[m.id];
  return {
    picture: icon(id), name: m.name, color, keyed: true, action,
    help: make('span', '', m.pitch, make('span', 'card-fact', m.ends), make('span', 'card-fact', best)),
  };
}

const TWIST_ICONS: Record<TwistId, IconId> = {
  blackout: 'candle-light', shrink: 'contract', lasers: 'laser-warning', lava: 'lava', hole: 'vortex', bounce: 'ping-pong-bat',
  oneBullet: 'silver-bullet', frozen: 'snowflake-1', hotCore: 'fire-bomb', noGuns: 'fist', twins: 'gemini', hunted: 'reaper-scythe',
  mirror: 'mirror-mirror', rewind: 'backward-time', swap: 'body-swapping', echo: 'echo-ripples', reversal: 'ghost',
};

const PAY_COLORS = ['', '#8fe0a4', '#ffd166', '#ff8f6b'] as const;

function coloured(id: IconId, color: number, className: string): SVGSVGElement {
  const picture = icon(id, className);
  picture.style.color = css(color);
  return picture;
}

/** An enemy as it looks in the arena, for cards. */
export function enemyIcon(id: EnemyId): SVGSVGElement {
  const { icon: name, color } = ENEMY_LOOKS[id];
  const picture = coloured(name, color, `enemy ${id}`);
  if (id === 'lurker') {
    const eyes = picture.firstElementChild!.cloneNode() as SVGPathElement;
    eyes.setAttribute('d', 'M204 275v44M308 275v44');
    eyes.setAttribute('class', 'eyes');
    picture.append(eyes);
  }
  return picture;
}
export const titanIcon = (id: TitanId): SVGSVGElement => coloured(TITAN_ICONS[id], TITANS[id].color, 'enemy');
export const arenaIcon = (id: ArenaId): SVGSVGElement => coloured(ARENA_ICONS[id], ARENAS[id].color, 'enemy');
/** One of your ghosts: it flies what you fly. */
export function shipIcon(ship: ShipId, color?: number): SVGSVGElement {
  const picture = icon(SHIP_LOOKS[ship].icon, 'enemy');
  if (color !== undefined) picture.style.color = css(color);
  return picture;
}

/** Icon and name of the boss that is coming. */
export const titanChip = (id: TitanId): HTMLElement =>
  make('span', 'enemies', make('span', 'enemy-chip big', titanIcon(id), TITANS[id].name));

const kindsOf = (kinds: Crowd['kinds']): EnemyId[] => Object.keys(kinds) as EnemyId[];

/** Icon and name of everyone who is coming. */
export const enemyChips = (kinds: Crowd['kinds']): HTMLElement =>
  make('span', 'enemies', ...kindsOf(kinds).map((id) =>
    make('span', 'enemy-chip', enemyIcon(id), ENEMIES[id].name)));

/** All 17 twists for an Obsession run. picked: called with whichever one you tap. */
export function twistMenu(start: TwistId, best: (id: TwistId) => number, picked: (id: TwistId) => void): HTMLElement {
  const detail = make('div', 'twist-detail');
  detail.setAttribute('aria-live', 'polite');
  const tiles = TWISTS.map((t) => {
    const tile = make('button', 'twist-tile', icon(TWIST_ICONS[t.id]), make('span', '', t.name)) as HTMLButtonElement;
    tile.type = 'button';
    tile.style.setProperty('--path', PAY_COLORS[t.danger]!);
    tile.addEventListener('click', () => {
      choose(t.id);
      picked(t.id);
    });
    return tile;
  });
  const choose = (id: TwistId) => {
    const t = twistOf(id);
    TWISTS.forEach((o, i) => tiles[i]!.setAttribute('aria-pressed', String(o.id === id)));
    detail.replaceChildren(
      make('div', 'twist-title', make('strong', '', t.name), make('span', 'pay', `Score ×${payOf([id])}`),
        make('span', 'twist-best', best(id) ? `Your best: ${points(best(id))}` : 'Not played yet')),
      make('p', '', t.help),
      t.ghosts ? make('span', 'enemies', make('span', 'enemy-chip yours', shipIcon(loadWallet().ship), 'Your own ghosts')) : enemyChips(t.enemies));
  };
  choose(start);
  return make('div', 'twist-menu', make('div', 'twist-tiles', ...tiles), detail);
}

export function twistCard(pick: TwistPick, game: Game, action: () => void): Card {
  const infos = pick.map(twistOf);
  const kinds: Crowd['kinds'] = Object.assign({}, ...infos.map((t) => t.enemies));
  const past = game.tracks.length;
  const titan = game.titanOf(game.round);
  const danger = Math.max(...infos.map((t) => t.danger));
  const enemies = titan
    ? make('span', 'enemies', ...(titan ? [make('span', 'enemy-chip', titanIcon(titan), TITANS[titan].name)] : []),
      ...(kinds.hunter ? [make('span', 'enemy-chip', enemyIcon('hunter'), ENEMIES.hunter.name)] : []))
    : infos[0]!.ghosts
      ? make('span', 'enemies', make('span', 'enemy-chip yours', shipIcon(game.model.id),
        pick[0] === 'reversal' ? 'Your past self' : past === 1 ? 'Your ghost' : 'Your ghosts'))
      : enemyChips(kinds);
  return {
    picture: icon(TWIST_ICONS[pick[0]!]),
    ...(pick[1] ? { extraPicture: icon(TWIST_ICONS[pick[1]]) } : {}),
    name: infos.map((t) => t.name).join(' + '), color: PAY_COLORS[danger]!, keyed: true, action,
    help: make('span', 'twist-help',
      make('span', 'pay', `Score ×${payOf(pick)}`),
      ...infos.map((t) => make('span', 'twist-rule', t.help)), enemies),
  };
}

export function twistChip(id: TwistId): HTMLElement {
  const t = twistOf(id);
  const chip = make('span', 'chip twist', icon(TWIST_ICONS[id]), make('span', 'twist-name', t.name));
  chip.title = t.help;
  return chip;
}

export function arenaChip(id: ArenaId): HTMLElement {
  const chip = make('span', 'chip place', icon(ARENA_ICONS[id]), make('span', 'twist-name', ARENAS[id].name));
  chip.style.color = css(ARENAS[id].color);
  chip.title = ARENAS[id].help;
  return chip;
}

/** One line for the pause screen. */
export const ruleLine = (name: string, help: string): HTMLElement => make('div', 'combo-line', make('strong', '', name), ` ${help}`);

/** For the pause screen. */
export const twistRules = (ids: readonly TwistId[]): HTMLElement[] =>
  ids.map((id) => ruleLine(twistOf(id).name, twistOf(id).help));
