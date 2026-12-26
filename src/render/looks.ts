import { ARENAS, type ArenaId } from '../config/arenas';
import type { TitanId } from '../config/bosses';
import { ENEMIES, OWNER, enemyOf, titanOfOwner, type EnemyId, type Threat } from '../config/enemies';

/**
 * How everything that can hurt you looks. Shapes are drawn once from the same outline in
 * the arena and on the cards, so what you were shown is what you meet.
 */
export interface Look {
  color: number;
  /** SVG path around the middle, facing right, at the size it has in the arena. */
  path: string;
  /** Extra lines that stay unfilled. */
  detail: string;
  /** Turns to where it aims. The others stay upright. */
  turns: boolean;
}

const circle = (r: number, x = 0, y = 0) =>
  `M${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}Z`;

export const ENEMY_LOOKS: Readonly<Record<EnemyId, Look>> = {
  chaser: { color: 0xff4040, path: 'M17 0L-11 -13L-3 0L-11 13Z', detail: 'M-15 -7L-10 0L-15 7', turns: true },
  sniper: {
    color: 0xb06bff, path: 'M0 -17L17 0L0 17L-17 0Z', turns: false,
    detail: `${circle(6)}M0 -11V-3M0 11V3M-11 0H-3M11 0H3`,
  },
  splitter: { color: 0x4fe07a, path: circle(18), detail: `${circle(9)}M0 -18V-9M0 18V9`, turns: false },
  thief: { color: 0xff9a3c, path: 'M-4 -17H4V4A6 6 0 1 1 -8 4H-15A13 13 0 1 0 11 4V-17Z', detail: '', turns: false },
  shielder: {
    color: 0x4d8dff, path: 'M15 0L7.5 13L-7.5 13L-15 0L-7.5 -13L7.5 -13Z', detail: 'M-5 -5L4 0L-5 5', turns: true,
  },
  lurker: {
    color: 0xf4f6ff, path: 'M-15 13C-18 -4 -11 -16 0 -16S18 -4 15 13L8 8L0 14L-8 8Z', detail: '', turns: false,
  },
  hunter: {
    color: 0xffffff, turns: false,
    path: 'M0 -17C-11 -17 -16 -10 -16 -3C-16 3 -13 6 -9 8V15H9V8C13 6 16 3 16 -3C16 -10 11 -17 0 -17Z',
    detail: `${circle(4, -6.5, -3)}${circle(4, 6.5, -3)}M0 3L-2 6H2ZM-4 15V10M0 15V10M4 15V10`,
  },
  mine: {
    color: 0xff4d5e, path: circle(8), turns: false,
    detail: 'M0 -8V-14M0 8V14M-8 0H-14M8 0H14M-6 -6L-10 -10M6 -6L10 -10M-6 6L-10 10M6 6L10 10',
  },
};

const HEX = 'M9 0L4.5 7.8H-4.5L-9 0L-4.5 -7.8H4.5Z';
const hex = (x: number, y: number) => `M${x + 5} ${y}l-2.5 4.3h-5l-2.5 -4.3l2.5 -4.3h5Z`;

/** Bosses of their own kind, for cards: they are too big and too lively for one picture in the arena. */
export const TITAN_ICONS: Readonly<Record<TitanId, { path: string; detail: string }>> = {
  colossus: { path: circle(18), detail: `${circle(8, -9)}${circle(8, 9)}${circle(3, -12.5)}${circle(3, -5.5)}${circle(3, 5.5)}${circle(3, 12.5)}` },
  overseer: { path: 'M-19 0C-10 -13 10 -13 19 0C10 13 -10 13 -19 0Z', detail: `${circle(7)}${circle(2)}M0 -10V-18M0 10V18M-9 -9L-14 -15M9 -9L14 -15M-9 9L-14 15M9 9L14 15` },
  hive: {
    path: HEX,
    detail: [0, 1, 2, 3, 4, 5].map((i) => hex(Math.round(Math.cos(i * 1.047 + 0.52) * 145) / 10, Math.round(Math.sin(i * 1.047 + 0.52) * 145) / 10)).join(''),
  },
  serpent: { path: 'M18 -8L6 -15L2 -8L6 -1Z', detail: `${circle(4.5, -4, -6)}${circle(4, -12, -1)}${circle(3.6, -13, 7)}${circle(3.2, -6, 12)}${circle(3, 2, 13)}${circle(3.6, 11, 12)}` },
  warden: { path: circle(8), detail: 'M-11.5 -13.8A18 18 0 1 0 11.5 -13.8M-8 -10A13 13 0 1 0 8 -10' },
};

/** 24 by 24 line icons, one per arena. */
export const ARENA_ICONS: Readonly<Record<ArenaId, string>> = {
  bumpers: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4M19 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4M5 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4M19 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  wormholes: 'M6 5a4 7 0 1 0 0 14 4 7 0 0 0 0-14M18 5a4 7 0 1 0 0 14 4 7 0 0 0 0-14M8 12h8M13 9l3 3-3 3',
  clockwork: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 12V5M12 12l5 3M12 11v2',
  embers: 'M4 19c4 0 3-6 7-6s4 4 8 1M12 3c1 3 4 4 4 7M8 8c0-2 1-3 1-5M19 7v2M5 14v1',
  grinder: 'M2 4l4 3-4 3 4 3-4 3 4 3M22 4l-4 3 4 3-4 3 4 3-4 3M9 9h6M13 7l2 2-2 2M15 15H9M11 13l-2 2 2 2',
};

/** One for each round that can leave a ghost. No cyan or gold: those are you and the cores. */
const GHOST_COLORS = [
  0xff5fa2, 0x6f8fff, 0xff8a3d, 0x62f08c, 0xd9a688, 0xa974ff, 0xff4f4f, 0xb4e643, 0xf56bff,
];
export const SHADOW_COLOR = 0xf4f0ff;
const ECHO_COLOR = 0xb7a6ff;

export const ghostColor = (round: number): number =>
  round < 1
    ? round === OWNER.echo ? ECHO_COLOR : enemyColor(round) ?? SHADOW_COLOR
    : GHOST_COLORS[(round - 1) % GHOST_COLORS.length]!;

function enemyColor(owner: number): number | null {
  if (owner === OWNER.arena) return ARENAS.bumpers.color;
  const enemy = enemyOf(owner);
  return enemy ? ENEMY_LOOKS[enemy.id].color : titanOfOwner(owner)?.color ?? null;
}

/** What to write above a ghost. Empty for one that needs no name. */
export function labelOf(round: number, met: ReadonlySet<Threat>): string {
  if (round > 0) return String(round);
  if (round === OWNER.echo) return 'Echo';
  if (round === OWNER.mirror) return 'Mirror';
  if (round === OWNER.friend) return 'Your copy';
  const enemy = enemyOf(round);
  return enemy && !met.has(enemy.id) ? ENEMIES[enemy.id].name : '';
}

export const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
