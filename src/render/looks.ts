import { ENEMIES, OWNER, enemyOf, type EnemyId, type Threat } from '../config/enemies';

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
  const enemy = enemyOf(owner);
  return enemy && ENEMY_LOOKS[enemy.id].color;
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
