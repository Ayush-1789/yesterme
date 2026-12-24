export type UpgradeId =
  | 'ricochet' | 'split' | 'blast' | 'piercer'
  | 'bulletTime' | 'mines' | 'orbital' | 'glass';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  /** What it does for you. */
  help: string;
  /** What it does in the hands of the ghosts you make from now on. */
  ghost: string;
}

export const UPGRADES: readonly Upgrade[] = [
  { id: 'ricochet', name: 'Ricochet', help: 'Your bullets bounce off walls once.', ghost: 'Their bullets bounce too.' },
  { id: 'split', name: 'Split shot', help: 'Fire three weaker bullets in a fan.', ghost: 'They fire three bullets at you.' },
  { id: 'blast', name: 'Blast dash', help: 'Your dash ends in an explosion.', ghost: 'Their dashes explode after a warning.' },
  { id: 'piercer', name: 'Piercer', help: 'Your bullets go through targets.', ghost: 'No extra danger.' },
  { id: 'bulletTime', name: 'Bullet time', help: 'Near misses slow ghosts and their bullets.', ghost: 'No extra danger.' },
  { id: 'mines', name: 'Mines', help: 'Each dash drops a mine.', ghost: 'They leave mines for you.' },
  { id: 'orbital', name: 'Orbital', help: 'A blade circles you and cuts what it touches.', ghost: 'Their blade cuts you.' },
  { id: 'glass', name: 'Glass cannon', help: 'Double damage, but lose a heart now.', ghost: 'No extra danger.' },
];
