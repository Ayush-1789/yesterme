import { BULLET, PLAYER, UPGRADE } from '../config/balance';
import { FIRST_SHIP, SHIPS, type ShipId } from '../config/ships';
import {
  MAX_LEVEL, combosOf, levelOf, originEffect, type ComboId, type Picks, type UpgradeId,
} from '../config/upgrades';
import { FIRST_WEAPON, WEAPONS, type WeaponId } from '../config/weapons';

/** What a ship and a list of picks add up to. You and your ghosts are both flown from one of these. */
export interface Build {
  picks: Picks;
  combos: ReadonlySet<ComboId>;
  weapon: WeaponId;

  damage: number;
  /** What one shot of a plain weapon would do in all, for whatever is measured in those. */
  power: number;
  /** Ticks between two shots, before anything that makes them faster. */
  cooldown: number;
  /** Times the speed of a plain bullet. */
  pace: number;
  bulletRadius: number;
  /** The same for bullets shot at you, which grow less. */
  hostileRadius: number;
  range: number;
  /** Bullets in the fan, and the aim steps between them. */
  fan: number;
  /** The same for a ghost, across the same angle. */
  hostileFan: number;
  spread: number;
  /** Times damage. 0: no such shot. */
  rearScale: number;
  sideScale: number;
  bounces: number;
  /** Range a bullet has left after a bounce, at least. */
  bounceRange: number;
  /** Damage gained, as a share, with each bounce, each target pierced, and once far away. */
  bounceGain: number;
  pierceGain: number;
  farGain: number;
  pierces: boolean;
  /** Extra shots per normal shot, and how much more after firing for a while. */
  fireBonus: number;
  hotBonus: number;
  /** Aim steps per tick. 0: flies straight. */
  turn: number;
  hostileTurn: number;
  sight: number;
  /** After a kill the bullet goes for something else. */
  retargets: boolean;
  recoils: boolean;
  /** Speed each shot throws you back at. */
  kick: number;
  knocks: boolean;

  /** Radius of the blast at the end of a dash. 0: none. */
  blastRadius: number;
  killsRefillDash: boolean;
  minesPerDash: number;
  mineRadius: number;
  minesPull: boolean;

  blades: number;
  bladeDamage: number;
  bladeRadius: number;
  bladesCutBullets: boolean;
  /** Length of bullet time. 0: none. */
  slowTicks: number;
  /** Your own speed in bullet time. */
  slowSpeed: number;
  shield: boolean;
  shieldInvuln: number;
  shieldPushes: boolean;
  shieldRecharges: boolean;
  killsSpeedUp: boolean;
}

function resolve(picks: Picks, ship: ShipId, weapon: WeaponId): Build {
  const level = (id: UpgradeId) => Math.min(MAX_LEVEL, levelOf(picks, id));
  /** The value for the level you have, or none without the upgrade. */
  const at = <T>(id: UpgradeId, values: readonly T[], none: T): T => {
    const l = level(id);
    return l === 0 ? none : values[l - 1]!;
  };
  const power = (id: UpgradeId) => 1 + originEffect(picks, id) * UPGRADE.originPower;
  const maxed = (id: UpgradeId) => level(id) === MAX_LEVEL;
  const U = UPGRADE;

  const W = WEAPONS[weapon];
  const own = BULLET.radius + BULLET.wider;
  const split = level('split') > 0;
  const bullets = at('split', U.split.bullets, 1);
  const strength = BULLET.damage
    * (1 + at('glass', U.glass.bonus, 0) * power('glass'))
    * (1 + at('heavy', U.heavy.bonus, 0) * power('heavy'))
    * (1 + at('piercer', U.piercer.bonus, 0));
  const weaker = split ? U.split.damageScale * power('split') : 1;
  // A weapon that fires many bullets gets more of them, not weaker ones.
  const many = W.pellets > 1;
  const fan = many ? W.pellets + Math.round((bullets - 1) * U.split.pellets) : bullets;
  return {
    picks: [...picks],
    combos: new Set(combosOf(picks).map((c) => c.id)),
    weapon,

    damage: strength * W.damage * (many ? (split ? power('split') : 1) : weaker),
    power: strength * weaker * bullets,
    cooldown: BULLET.cooldown * W.cooldown,
    pace: W.pace,
    bulletRadius: (W.radius ?? own) + at('heavy', U.heavy.radius, own) - own,
    hostileRadius: (W.hostileRadius ?? BULLET.radius) + at('heavy', U.heavy.hostileRadius, BULLET.radius) - BULLET.radius,
    range: BULLET.range * W.range * SHIPS[ship].range * (1 + at('longshot', U.longshot.bonus, 0) * power('longshot')),
    fan,
    hostileFan: many ? W.hostilePellets + (split ? 1 : 0) : fan,
    spread: many ? W.spread : picks[0] === 'longshot' ? U.split.beamSpread : U.split.spread,
    rearScale: at('tail', U.tail.rear, 0) * power('tail'),
    sideScale: at('tail', U.tail.side, 0) * power('tail'),
    bounces: at('ricochet', U.ricochet.bounces, 0),
    bounceRange: BULLET.range * U.ricochet.rangeAfter * power('ricochet'),
    bounceGain: at('ricochet', U.ricochet.gain, 0) * power('ricochet'),
    pierces: level('piercer') > 0,
    // A weakened piercer loses damage with each target instead.
    pierceGain: level('piercer') > 0 ? at('piercer', U.piercer.gain, 0) + power('piercer') - 1 : 0,
    farGain: at('longshot', U.longshot.farGain, 0) * power('longshot'),
    fireBonus: at('rapid', U.rapid.bonus, 0) * power('rapid'),
    hotBonus: at('rapid', U.rapid.hotBonus, 0) * power('rapid'),
    turn: Math.round(at('seeker', U.seeker.turn, 0) * power('seeker')),
    hostileTurn: at('seeker', U.seeker.ghostTurn, 0),
    sight: U.seeker.sight * power('seeker'),
    retargets: maxed('seeker'),
    recoils: level('heavy') > 0,
    kick: W.kick + (level('heavy') > 0 ? U.heavy.kick : 0),
    knocks: maxed('heavy'),

    blastRadius: at('blast', U.blast.radius, 0) * power('blast'),
    killsRefillDash: maxed('blast'),
    minesPerDash: at('mines', U.mines.perDash, 0),
    mineRadius: U.mines.radius * power('mines'),
    minesPull: maxed('mines'),

    blades: at('orbital', U.orbital.blades, 0),
    bladeDamage: U.orbital.damage * power('orbital'),
    bladeRadius: U.orbital.radius * power('orbital'),
    bladesCutBullets: maxed('orbital'),
    slowTicks: Math.round(at('bulletTime', U.bulletTime.ticks, 0) * power('bulletTime')),
    slowSpeed: at('bulletTime', U.bulletTime.ownSpeed, 1),
    shield: level('shield') > 0,
    shieldInvuln: Math.round(PLAYER.hurtInvulnTicks * power('shield')),
    shieldPushes: level('shield') >= 2,
    shieldRecharges: maxed('shield'),
    killsSpeedUp: maxed('glass'),
  };
}

const known = new Map<string, Build>();

export function buildOf(picks: Picks, ship: ShipId = FIRST_SHIP, weapon: WeaponId = FIRST_WEAPON): Build {
  const key = `${ship}|${weapon}|${picks.join()}`;
  let build = known.get(key);
  if (!build) known.set(key, (build = resolve(picks, ship, weapon)));
  return build;
}
