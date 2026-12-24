export type UpgradeId =
  | 'ricochet' | 'split' | 'blast' | 'piercer'
  | 'bulletTime' | 'mines' | 'orbital' | 'glass'
  | 'longshot' | 'rapid' | 'seeker' | 'tail' | 'shield';

/** What part of your ship it changes. */
export type UpgradeKind = 'weapon' | 'dash' | 'defence';

export interface Upgrade {
  id: UpgradeId;
  kind: UpgradeKind;
  name: string;
  /** What it does for you. */
  help: string;
  /** What it does in the hands of the ghosts you make from now on. Null: nothing. */
  ghost: string | null;
}

export const UPGRADES: readonly Upgrade[] = [
  { id: 'ricochet', kind: 'weapon', name: 'Ricochet', help: 'Your bullets bounce off walls once.', ghost: 'Their bullets bounce too.' },
  { id: 'split', kind: 'weapon', name: 'Split shot', help: 'Fire three weaker bullets in a fan.', ghost: 'They fire three bullets at you.' },
  { id: 'blast', kind: 'dash', name: 'Blast dash', help: 'Your dash ends in an explosion.', ghost: 'Their dashes explode after a warning.' },
  { id: 'piercer', kind: 'weapon', name: 'Piercer', help: 'Your bullets go through targets.', ghost: null },
  { id: 'bulletTime', kind: 'defence', name: 'Bullet time', help: 'Near misses slow ghosts and their bullets.', ghost: null },
  { id: 'mines', kind: 'dash', name: 'Mines', help: 'Each dash drops a mine.', ghost: 'They leave mines for you.' },
  { id: 'orbital', kind: 'defence', name: 'Orbital', help: 'A blade circles you and cuts what it touches.', ghost: 'Their blade cuts you.' },
  { id: 'glass', kind: 'weapon', name: 'Glass cannon', help: 'Double damage, but lose a heart now.', ghost: null },
  { id: 'longshot', kind: 'weapon', name: 'Long shot', help: 'Your bullets fly 60% farther.', ghost: 'Their bullets reach farther too.' },
  { id: 'rapid', kind: 'weapon', name: 'Rapid fire', help: 'You shoot a third faster.', ghost: 'They shoot just as fast.' },
  { id: 'seeker', kind: 'weapon', name: 'Seeker', help: 'Your bullets curve towards targets.', ghost: 'Their bullets bend towards you a little.' },
  { id: 'tail', kind: 'weapon', name: 'Tail gun', help: 'Every shot also fires one behind you.', ghost: 'They shoot backwards too.' },
  { id: 'shield', kind: 'defence', name: 'Shield', help: 'Blocks the first hit you take each round.', ghost: 'The first hit on each of them is blocked.' },
];
