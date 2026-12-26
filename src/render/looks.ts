import { ARENAS, type ArenaId } from '../config/arenas';
import type { TitanId } from '../config/bosses';
import { ENEMIES, OWNER, enemyOf, titanOfOwner, type EnemyId, type Threat } from '../config/enemies';
import type { DropId } from '../config/drops';
import type { ShipId, UltimateId } from '../config/ships';
import type { BoosterId } from '../config/shop';
import { FAKE_COLOR, SURPRISES } from '../config/surprises';
import type { UpgradeId } from '../config/upgrades';
import type { WeaponId } from '../config/weapons';
import type { IconId } from './icons';

/**
 * How everything that can hurt you looks. The arena and the cards use the same icon, so what
 * you were shown is what you meet.
 */
export interface Look {
  color: number;
  icon: IconId;
  /** How wide it is in the arena. */
  size: number;
  /** Turns to where it aims, from an icon that points this many degrees off to the right. Null: stays upright. */
  turns: number | null;
}

export const ENEMY_LOOKS: Readonly<Record<EnemyId, Look>> = {
  chaser: { color: 0xff4040, icon: 'shark-jaws', size: 40, turns: 90 },
  sniper: { color: 0xb06bff, icon: 'human-target', size: 40, turns: null },
  splitter: { color: 0x4fe07a, icon: 'slime', size: 44, turns: null },
  thief: { color: 0xff9a3c, icon: 'bandit', size: 38, turns: null },
  shielder: { color: 0x4d8dff, icon: 'spartan-helmet', size: 36, turns: null },
  lurker: { color: 0xf4f6ff, icon: 'spider-alt', size: 44, turns: null },
  hunter: { color: 0xffffff, icon: 'grim-reaper', size: 48, turns: null },
  mine: { color: 0xff4d5e, icon: 'spiked-ball', size: 30, turns: null },
};

/** Each ship has a shape of its own, on you and on your ghosts. turns: as in Look. */
export const SHIP_LOOKS: Readonly<Record<ShipId, { icon: IconId; size: number; turns: number }>> = {
  dart: { icon: 'jet-fighter', size: 42, turns: 45 },
  drifter: { icon: 'scout-ship', size: 42, turns: 90 },
  longshot: { icon: 'starfighter', size: 42, turns: 90 },
  phantom: { icon: 'stealth-bomber', size: 38, turns: 90 },
};

export const ULTIMATE_ICONS: Readonly<Record<UltimateId, IconId>> = {
  nova: 'bright-explosion', decoy: 'target-dummy', stop: 'time-trap', betrayal: 'puppet',
};

export const TITAN_ICONS: Readonly<Record<TitanId, IconId>> = {
  colossus: 'gooey-daemon', overseer: 'all-seeing-eye', hive: 'beehive', serpent: 'sea-serpent', warden: 'locked-fortress',
};
/** The boss made of your ghosts. */
export const BOSS_ICON: IconId = 'daemon-skull';

export const ARENA_ICONS: Readonly<Record<ArenaId, IconId>> = {
  bumpers: 'bouncing-spring', wormholes: 'magic-portal', clockwork: 'clockwork', embers: 'campfire', grinder: 'gears',
};

export const WEAPON_ICONS: Readonly<Record<WeaponId, IconId>> = {
  blaster: 'ray-gun', shotgun: 'sawed-off-shotgun', beam: 'laser-turret', blade: 'crescent-blade',
};

export const BOOSTER_ICONS: Readonly<Record<BoosterId, IconId>> = {
  reroll: 'rolling-dices', headStart: 'battery-100', wide: 'card-pick',
};

export const DROP_ICONS: Readonly<Record<DropId, IconId>> = { giant: 'giant', flame: 'flamer', speed: 'sprint' };

export const UPGRADE_ICONS: Readonly<Record<UpgradeId, IconId>> = {
  ricochet: 'bouncing-sword', split: 'striking-arrows', blast: 'fire-dash', piercer: 'supersonic-arrow',
  bulletTime: 'stopwatch', mines: 'land-mine', orbital: 'orbital', glass: 'cracked-glass', longshot: 'spyglass',
  rapid: 'minigun', seeker: 'missile-swarm', tail: 'scorpion-tail', shield: 'checked-shield', heavy: 'cannon',
};

/** One for each round that can leave a ghost. No cyan, gold or lime: those are you, the cores and the fake cores. */
const GHOST_COLORS = [
  0xff5fa2, 0x6f8fff, 0xff8a3d, 0x62f08c, 0xd9a688, 0xa974ff, 0xff4f4f, 0xb4c2dd, 0xf56bff,
];
export const SHADOW_COLOR = 0xf4f0ff;
const ECHO_COLOR = 0xb7a6ff;

export const ghostColor = (round: number): number =>
  round < 1
    ? round === OWNER.echo ? ECHO_COLOR : enemyColor(round) ?? SHADOW_COLOR
    : GHOST_COLORS[(round - 1) % GHOST_COLORS.length]!;

function enemyColor(owner: number): number | null {
  if (owner === OWNER.arena) return ARENAS.bumpers.color;
  if (owner === OWNER.surprise) return SURPRISES.rush.color;
  if (owner === OWNER.fake) return FAKE_COLOR;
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
