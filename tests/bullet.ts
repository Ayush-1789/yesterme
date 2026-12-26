import { BULLET } from '../src/config/balance';
import { buildOf } from '../src/sim/build';
import type { Bullet } from '../src/sim/game';

/** One of your bullets, motionless and without upgrades, unless told otherwise. */
export const bullet = (over: Partial<Bullet>): Bullet => ({
  x: 0, y: 0, vx: 0, vy: 0, aim: 0, ticksLeft: 5, hostile: false, owner: 0, damage: BULLET.damage,
  radius: BULLET.radius + BULLET.wider, build: buildOf([]), bounces: 0, flown: 0, split: false, returns: false, homeX: 0, homeY: 0,
  blade: false, pace: 1, wild: false, twin: false, warped: false, pierced: null, nearMiss: 'none', from: null, back: false, again: false, thrown: false, ...over,
});
