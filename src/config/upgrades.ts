export type UpgradeId =
  | 'ricochet' | 'split' | 'blast' | 'piercer'
  | 'bulletTime' | 'mines' | 'orbital' | 'glass'
  | 'longshot' | 'rapid' | 'seeker' | 'tail' | 'shield' | 'heavy';

/** What part of your ship it changes. */
export type UpgradeKind = 'weapon' | 'dash' | 'defence';

export const MAX_LEVEL = 3;

type PerLevel<T> = readonly [T, T, T];

export interface Upgrade {
  id: UpgradeId;
  kind: UpgradeKind;
  name: string;
  /** What picking it for the first, second and third time does for you. */
  help: PerLevel<string>;
  /** What each level does in the hands of the ghosts you make from then on. Null: nothing. */
  ghost: PerLevel<string | null>;
  /** What it does to later upgrades when it is your first pick. */
  origin: {
    stronger: readonly UpgradeId[];
    weaker: readonly UpgradeId[];
    /** Upgrades it changes in some other way, and how. */
    reshapes?: Partial<Record<UpgradeId, string>>;
  };
}

export const UPGRADES: readonly Upgrade[] = [
  {
    id: 'ricochet', kind: 'weapon', name: 'Ricochet',
    help: ['Your bullets bounce off walls once.', 'Your bullets bounce twice.', 'Every bounce adds 50% damage.'],
    ghost: ['Their bullets bounce too.', 'Their bullets bounce twice.', null],
    origin: { stronger: ['split', 'tail'], weaker: ['piercer'] },
  },
  {
    id: 'split', kind: 'weapon', name: 'Split shot',
    help: ['Fire three weaker bullets in a fan.', 'Fire four bullets.', 'Fire five bullets.'],
    ghost: ['They fire three bullets at you.', 'They fire four.', 'They fire five.'],
    origin: { stronger: ['rapid', 'ricochet'], weaker: ['longshot'] },
  },
  {
    id: 'blast', kind: 'dash', name: 'Blast dash',
    help: ['Your dash ends in an explosion.', 'A bigger explosion.', 'Killing a ghost refills your dash.'],
    ghost: ['Their dashes explode after a warning.', 'Their explosions are bigger too.', null],
    origin: { stronger: ['mines', 'shield'], weaker: ['longshot'] },
  },
  {
    id: 'piercer', kind: 'weapon', name: 'Piercer',
    help: ['Your bullets go through targets.', '50% more damage.', 'Each target a bullet goes through adds 25% damage.'],
    ghost: [null, null, null],
    origin: { stronger: ['longshot', 'glass'], weaker: ['split'] },
  },
  {
    id: 'bulletTime', kind: 'defence', name: 'Bullet time',
    help: ['Near misses slow ghosts and their bullets. You slow down a little too.', 'It lasts longer.', 'You keep your full speed in it.'],
    ghost: [null, null, null],
    origin: { stronger: ['glass', 'seeker'], weaker: ['shield'] },
  },
  {
    id: 'mines', kind: 'dash', name: 'Mines',
    help: ['Each dash drops a mine.', 'Two mines per dash.', 'Mines pull ghosts in.'],
    ghost: ['They leave mines for you.', 'They leave two per dash.', 'Their mines pull you in.'],
    origin: { stronger: ['blast', 'orbital'], weaker: ['rapid'] },
  },
  {
    id: 'orbital', kind: 'defence', name: 'Orbital',
    help: ['A blade circles you and cuts what it touches.', 'Two blades.', 'Your blades cut bullets out of the air.'],
    ghost: ['Their blade cuts you.', 'They have two blades.', 'Their blades cut your bullets.'],
    origin: { stronger: ['shield', 'mines'], weaker: ['longshot'] },
  },
  {
    id: 'glass', kind: 'weapon', name: 'Glass cannon',
    help: ['Double damage, but lose a heart now.', 'Triple damage, at no extra cost.', 'Killing a ghost speeds you up for a moment.'],
    ghost: [null, null, null],
    origin: { stronger: ['piercer', 'longshot'], weaker: ['shield'] },
  },
  {
    id: 'longshot', kind: 'weapon', name: 'Long shot',
    help: ['Your bullets fly 60% farther.', 'They fly twice as far as normal.', 'Bullets that have flown far do 50% more damage.'],
    ghost: ['Their bullets reach farther too.', 'Their bullets reach even farther.', null],
    origin: { stronger: ['piercer'], weaker: ['orbital'], reshapes: { split: 'becomes a tight beam' } },
  },
  {
    id: 'rapid', kind: 'weapon', name: 'Rapid fire',
    help: ['You shoot a third faster.', 'You shoot faster still.', 'The longer you fire, the faster you shoot.'],
    ghost: ['They shoot just as fast.', 'They shoot just as fast.', 'They shoot just as fast.'],
    origin: { stronger: ['split', 'tail'], weaker: ['glass'] },
  },
  {
    id: 'seeker', kind: 'weapon', name: 'Seeker',
    help: ['Your bullets curve a little towards targets.', 'They curve a bit more.', 'After a kill, the bullet flies on to a new target.'],
    ghost: ['Their bullets bend towards you a little.', 'Their bullets bend a bit more.', null],
    origin: { stronger: ['bulletTime'], weaker: ['rapid', 'split'] },
  },
  {
    id: 'tail', kind: 'weapon', name: 'Tail gun',
    help: ['Every shot also fires one behind you.', 'The shot behind you does 50% more damage.', 'You shoot to both sides too.'],
    ghost: ['They shoot backwards too.', null, 'They shoot to both sides too.'],
    origin: { stronger: ['ricochet', 'rapid'], weaker: ['seeker'] },
  },
  {
    id: 'shield', kind: 'defence', name: 'Shield',
    help: ['Blocks the first hit you take each round.', 'When it breaks, it pushes ghosts away.', 'It comes back once a round.'],
    ghost: ['The first hit on each of them is blocked.', 'When theirs breaks, it pushes you away.', 'Theirs comes back once too.'],
    origin: { stronger: ['orbital', 'blast'], weaker: ['glass'] },
  },
  {
    id: 'heavy', kind: 'weapon', name: 'Heavy shot',
    help: ['Big, powerful bullets, but each shot kicks you back and throws off your aim.', 'Even bigger bullets.', 'Your hits knock ghosts back.'],
    ghost: ['Their bullets are bigger.', 'Their bullets are bigger still.', null],
    origin: { stronger: ['piercer', 'glass'], weaker: ['rapid'] },
  },
];

const BY_ID = new Map(UPGRADES.map((u) => [u.id, u]));
export const upgradeOf = (id: UpgradeId): Upgrade => BY_ID.get(id)!;

export type ComboId =
  | 'pinball' | 'lastStand' | 'chain' | 'railgun' | 'storm' | 'boomerang' | 'buzzsaw' | 'timeBomb';

/** Unlocked by owning every upgrade it needs, at any level. */
export interface Combo {
  id: ComboId;
  name: string;
  needs: readonly UpgradeId[];
  help: string;
  ghost: string;
}

export const COMBOS: readonly Combo[] = [
  { id: 'pinball', name: 'Pinball', needs: ['ricochet', 'split'], help: 'Bullets split when they bounce.', ghost: 'Their bullets split too.' },
  { id: 'lastStand', name: 'Last stand', needs: ['glass', 'shield'], help: 'Triple damage for 3 seconds when your shield breaks.', ghost: 'Breaking their shield makes their bullets bigger for 3 seconds.' },
  { id: 'chain', name: 'Chain reaction', needs: ['blast', 'mines'], help: 'Your dash sets off every mine, each bigger than the last.', ghost: 'Their dashes set off their mines, after a warning.' },
  { id: 'railgun', name: 'Railgun', needs: ['longshot', 'piercer', 'glass'], help: 'Every fifth shot is a beam across the arena.', ghost: 'They fire beams too, after a warning line.' },
  { id: 'storm', name: 'Bullet storm', needs: ['split', 'rapid', 'tail'], help: 'A full ring of bullets every 3 seconds while you shoot.', ghost: 'They fire rings too, after a warning.' },
  { id: 'boomerang', name: 'Boomerang', needs: ['ricochet', 'longshot', 'tail'], help: 'Bullets go through targets, fly back and hit again.', ghost: 'Their bullets fly back too.' },
  { id: 'buzzsaw', name: 'Buzzsaw', needs: ['orbital', 'shield', 'blast'], help: 'Your dash hurls blades outward.', ghost: 'Their dashes hurl blades too, after a warning.' },
  { id: 'timeBomb', name: 'Time bomb', needs: ['bulletTime', 'mines', 'seeker'], help: 'Ghosts killed in slow motion become homing mines.', ghost: 'When one dies, it leaves a slow mine that follows you.' },
];

/**
 * Everything you picked, in order. The first is your Origin, and picking something
 * again raises its level, so this list alone describes a whole ship.
 */
export type Picks = readonly UpgradeId[];

export const levelOf = (picks: Picks, id: UpgradeId): number => picks.filter((p) => p === id).length;

export const combosOf = (picks: Picks): Combo[] =>
  COMBOS.filter((c) => c.needs.every((id) => picks.includes(id)));

/** How the Origin treats an upgrade: 1 is stronger, -1 weaker, 0 neither. */
export function originEffect(picks: Picks, id: UpgradeId): -1 | 0 | 1 {
  if (!picks[0]) return 0;
  const { stronger, weaker } = upgradeOf(picks[0]).origin;
  return stronger.includes(id) ? 1 : weaker.includes(id) ? -1 : 0;
}

/** What taking this upgrade would mean for combos. */
export function comboHints(picks: Picks, id: UpgradeId): { unlocks: Combo[]; near: { combo: Combo; missing: UpgradeId }[] } {
  const unlocks: Combo[] = [];
  const near: { combo: Combo; missing: UpgradeId }[] = [];
  if (picks.includes(id)) return { unlocks, near };
  for (const combo of COMBOS) {
    if (!combo.needs.includes(id)) continue;
    const missing = combo.needs.filter((n) => n !== id && !picks.includes(n));
    if (missing.length === 0) unlocks.push(combo);
    else if (missing.length === 1) near.push({ combo, missing: missing[0]! });
  }
  return { unlocks, near };
}
