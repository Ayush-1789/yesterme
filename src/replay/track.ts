import type { UpgradeId } from '../config/upgrades';

/** What a player actually did in one round, tick by tick. Ghosts play this back. */
export const TRACK_FIRED = 1;
export const TRACK_DASHING = 2;
export const TRACK_DASH_START = 4;
export const TRACK_DASH_END = 8;
export const TRACK_ULTIMATE = 16;
/** Instead of a shot: every fifth one with Railgun. */
export const TRACK_BEAM = 32;
/** A ring of bullets on top of the shot, with Bullet storm. */
export const TRACK_STORM = 64;

export interface Track {
  round: number;
  /** Your picks up to that round, in order. */
  upgrades: readonly UpgradeId[];
  x: Float64Array;
  y: Float64Array;
  aim: Uint16Array;
  flags: Uint8Array;
}

export const createTrack = (round: number, ticks: number, upgrades: readonly UpgradeId[]): Track => ({
  round,
  upgrades: [...upgrades],
  x: new Float64Array(ticks),
  y: new Float64Array(ticks),
  aim: new Uint16Array(ticks),
  flags: new Uint8Array(ticks),
});
