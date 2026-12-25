import type { TwistId } from '../config/twists';
import type { Game } from './game';
import type { Twist } from './twist';
import { BlackHole, Blackout, DoubleBounce, Lasers, Lava, Shrink } from './twistsArena';
import { Echo, Mirror, Reversal, Rewind, Swap } from './twistsGhosts';
import { FrozenTime, HotCore, Hunted, NoGuns, OneBullet, Twins } from './twistsRules';

const MAKE: Record<TwistId, new (game: Game) => Twist> = {
  blackout: Blackout, shrink: Shrink, lasers: Lasers, lava: Lava, hole: BlackHole, bounce: DoubleBounce,
  oneBullet: OneBullet, frozen: FrozenTime, hotCore: HotCore, noGuns: NoGuns, twins: Twins, hunted: Hunted,
  mirror: Mirror, rewind: Rewind, swap: Swap, echo: Echo, reversal: Reversal,
};

export const createTwist = (id: TwistId, game: Game): Twist => new MAKE[id](game);
