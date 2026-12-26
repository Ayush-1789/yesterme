import { FIRST_SHIP, type ShipId } from '../config/ships';
import type { UpgradeId } from '../config/upgrades';
import { FIRST_WEAPON, type WeaponId } from '../config/weapons';

/** What a player actually did in one round, tick by tick. Ghosts play this back. */
export const TRACK_FIRED = 1;
export const TRACK_DASHING = 2;
export const TRACK_DASH_START = 4;
export const TRACK_DASH_END = 8;
export const TRACK_ULTIMATE = 16;
/** Instead of a shot: every fifth one with Railgun, and all of them with a Charge beam. */
export const TRACK_BEAM = 32;
/** A ring of bullets on top of the shot, with Bullet storm. */
export const TRACK_STORM = 64;
/** Threw back what you had caught. */
export const TRACK_THROW = 128;

export interface Track {
  round: number;
  /** Your picks up to that round, in order. */
  upgrades: readonly UpgradeId[];
  ship: ShipId;
  weapon: WeaponId;
  x: Float64Array;
  y: Float64Array;
  aim: Uint16Array;
  flags: Uint8Array;
}

export const createTrack = (
  round: number, ticks: number, upgrades: readonly UpgradeId[], ship: ShipId = FIRST_SHIP, weapon: WeaponId = FIRST_WEAPON,
): Track => ({
  round,
  upgrades: [...upgrades],
  ship,
  weapon,
  x: new Float64Array(ticks),
  y: new Float64Array(ticks),
  aim: new Uint16Array(ticks),
  flags: new Uint8Array(ticks),
});

/** Twice the room, for a recording without an end in sight. */
export function extend(t: Track): Track {
  const longer = createTrack(t.round, t.x.length * 2, t.upgrades, t.ship, t.weapon);
  for (const key of ['x', 'y', 'aim', 'flags'] as const) longer[key].set(t[key]);
  return longer;
}

/** The same dash, but the other way: it ends where it began. */
export const dashBack = (flags: number): number =>
  (flags & ~(TRACK_DASH_START | TRACK_DASH_END))
  | (flags & TRACK_DASH_START ? TRACK_DASH_END : 0) | (flags & TRACK_DASH_END ? TRACK_DASH_START : 0);

/**
 * A round that ended early leaves a ghost for longer ones: it turns around and flies back the way
 * it came, still shooting. Ultimates and throws happen only once.
 */
export function flyBack(t: Track, recorded: number): void {
  for (let i = recorded; i < t.x.length && recorded > 0; i++) {
    // There and back again, however short it was.
    const lap = i % (2 * recorded);
    const at = lap < recorded ? lap : 2 * recorded - 1 - lap;
    const flags = t.flags[at]! & ~(TRACK_ULTIMATE | TRACK_THROW);
    t.x[i] = t.x[at]!;
    t.y[i] = t.y[at]!;
    t.aim[i] = t.aim[at]!;
    t.flags[i] = lap < recorded ? flags : dashBack(flags);
  }
}

/** A piece of a longer recording. If that is not long enough, it ends standing still. */
export function cut(
  t: Track, from: number, ticks: number, recorded: number, round: number, upgrades: readonly UpgradeId[],
): Track {
  const piece = createTrack(round, ticks, upgrades, t.ship, t.weapon);
  const start = Math.max(0, Math.min(from, recorded - ticks));
  for (let i = 0; i < ticks; i++) {
    const at = Math.min(start + i, Math.max(0, recorded - 1));
    piece.x[i] = t.x[at]!;
    piece.y[i] = t.y[at]!;
    piece.aim[i] = t.aim[at]!;
    piece.flags[i] = start + i < recorded ? t.flags[at]! : 0;
  }
  return piece;
}
