import { ARENAS, type ArenaId } from '../config/arenas';
import { TITANS, type TitanId } from '../config/bosses';
import { ENEMIES, type EnemyId } from '../config/enemies';
import type { Crowd, Mode, ModeId } from '../config/modes';
import { TWISTS, payOf, twistOf, type TwistId, type TwistPick } from '../config/twists';
import { ARENA_ICONS, ENEMY_LOOKS, TITAN_ICONS, css } from '../render/looks';
import type { Game } from '../sim/game';
import { make, points, svg } from './dom';
import type { Card } from './ui';

const MODE_LOOKS: Record<ModeId, { color: string; icon: string }> = {
  classic: { color: '#7df9ff', icon: 'M21 12 5 4l4 8-4 8ZM3 8v8' },
  twist: { color: '#f56bff', icon: 'M3 7h4c6 0 4 10 10 10h4M3 17h4c2 0 3-1 4-3M13 10c1-2 2-3 4-3h4M18 4l3 3-3 3M18 14l3 3-3 3' },
  obsession: { color: '#ff8f6b', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 1v4M12 19v4M1 12h4M19 12h4' },
  endless: { color: '#ffd166', icon: 'M12 12C9 7 3 7 3 12s6 5 9 0 9-5 9 0-6 5-9 0Z' },
};

export function modeCard(m: Mode, best: number, action: () => void): Card {
  const { color, icon } = MODE_LOOKS[m.id];
  return {
    picture: svg('0 0 24 24', icon), name: m.name, color, keyed: true, action,
    help: make('span', '', m.pitch,
      make('span', 'card-fact', m.ends),
      make('span', 'card-fact', best ? `Your best: ${points(best)}` : 'Not played yet')),
  };
}

/** 24 by 24 line icons, one per twist. */
const TWIST_ICONS: Record<TwistId, string> = {
  blackout: 'M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10Z',
  shrink: 'M3 3h18v18H3ZM8 8h8v8H8ZM3 3l5 5M21 3l-5 5M3 21l5-5M21 21l-5-5',
  lasers: 'M3 6h7M15 6h6M3 12h2M10 12h11M3 18h10M18 18h3',
  lava: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 1 2 2 2 3-5Z',
  hole: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 4c6 0 9 5 8 9M12 20c-6 0-9-5-8-9M20 12c0 5-4 8-8 8M4 12c0-5 4-8 8-8',
  bounce: 'M3 4 9 20 14 8l4 12M15 20h3v-4',
  oneBullet: 'M12 3c3 3 4 6 4 9v5H8v-5c0-3 1-6 4-9ZM8 21h8',
  frozen: 'M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 4l3 3 3-3M9 20l3-3 3 3',
  hotCore: 'M12 7 18 14 12 21 6 14ZM12 7V4M12 4c1-2 3-2 4-1M18 5l2-1M18 8l2 1',
  noGuns: 'M3 8h10M3 16h10M3 12h6M12 5l8 7-8 7',
  twins: 'M10 12 3 7v10ZM14 12l7-5v10ZM12 3v3M12 10v4M12 18v3',
  hunted: 'M12 3c-5 0-8 3-8 7 0 3 1 4 4 6v4h8v-4c3-2 4-3 4-6 0-4-3-7-8-7M9 10v2M15 10v2M11 17v3M14 17v3',
  mirror: 'M12 3v18M9 7 3 12l6 5ZM15 7l6 5-6 5Z',
  rewind: 'M11 6 3 12l8 6ZM21 6l-8 6 8 6Z',
  swap: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  echo: 'M9 12a2 2 0 1 0 0 .1M13 7a7 7 0 0 1 0 10M17 4a11 11 0 0 1 0 16',
  reversal: 'M4 9a8 8 0 0 1 14-2M18 3v4h-4M20 15a8 8 0 0 1-14 2M6 21v-4h4',
};

const PAY_COLORS = ['', '#8fe0a4', '#ffd166', '#ff8f6b'] as const;

/** An enemy as it looks in the arena, for cards. */
export function enemyIcon(id: EnemyId): SVGSVGElement {
  const { path, detail, color } = ENEMY_LOOKS[id];
  const picture = svg('-20 -20 40 40', path + detail, `enemy ${id}`);
  picture.style.color = css(color);
  if (id === 'lurker') {
    const eyes = picture.firstElementChild!.cloneNode() as SVGPathElement;
    eyes.setAttribute('d', 'M-6 -7v8M6 -7v8');
    eyes.setAttribute('class', 'eyes');
    picture.append(eyes);
  }
  return picture;
}

export function titanIcon(id: TitanId): SVGSVGElement {
  const picture = svg('-20 -20 40 40', TITAN_ICONS[id].path + TITAN_ICONS[id].detail, 'enemy titan');
  picture.style.color = css(TITANS[id].color);
  return picture;
}

export function arenaIcon(id: ArenaId): SVGSVGElement {
  const picture = svg('0 0 24 24', ARENA_ICONS[id], 'enemy place');
  picture.style.color = css(ARENAS[id].color);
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
    const tile = make('button', 'twist-tile', svg('0 0 24 24', TWIST_ICONS[t.id]), make('span', '', t.name)) as HTMLButtonElement;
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
      t.ghosts ? make('span', 'enemies', make('span', 'enemy-chip yours', shipIcon(), 'Your own ghosts')) : enemyChips(t.enemies));
  };
  choose(start);
  return make('div', 'twist-menu', make('div', 'twist-tiles', ...tiles), detail);
}

const shipIcon = (): SVGSVGElement => svg('-20 -20 40 40', 'M17 0L-12 -12L-6 0L-12 12Z', 'enemy');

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
      ? make('span', 'enemies', make('span', 'enemy-chip yours', shipIcon(),
        pick[0] === 'reversal' ? 'Your past self' : past === 1 ? 'Your ghost' : 'Your ghosts'))
      : enemyChips(kinds);
  return {
    picture: svg('0 0 24 24', TWIST_ICONS[pick[0]!]),
    ...(pick[1] ? { extraPicture: svg('0 0 24 24', TWIST_ICONS[pick[1]]) } : {}),
    name: infos.map((t) => t.name).join(' + '), color: PAY_COLORS[danger]!, keyed: true, action,
    help: make('span', 'twist-help',
      make('span', 'pay', `Score ×${payOf(pick)}`),
      ...infos.map((t) => make('span', 'twist-rule', t.help)), enemies),
  };
}

export function twistChip(id: TwistId): HTMLElement {
  const t = twistOf(id);
  const chip = make('span', 'chip twist', svg('0 0 24 24', TWIST_ICONS[id]), make('span', 'twist-name', t.name));
  chip.title = t.help;
  return chip;
}

export function arenaChip(id: ArenaId): HTMLElement {
  const chip = make('span', 'chip place', svg('0 0 24 24', ARENA_ICONS[id]), make('span', 'twist-name', ARENAS[id].name));
  chip.style.color = css(ARENAS[id].color);
  chip.title = ARENAS[id].help;
  return chip;
}

/** One line for the pause screen. */
export const ruleLine = (name: string, help: string): HTMLElement => make('div', 'combo-line', make('strong', '', name), ` ${help}`);

/** For the pause screen. */
export const twistRules = (ids: readonly TwistId[]): HTMLElement[] =>
  ids.map((id) => ruleLine(twistOf(id).name, twistOf(id).help));
