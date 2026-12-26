import type { TwistId } from '../config/twists';
import type { ArenaId } from '../config/arenas';
import type { Build } from './build';
import type { Bullet, Core, Game, Ghost, Player } from './game';

type Spot = { x: number; y: number };

/**
 * Something that holds for a round: a twist, or the arena you are in. The game asks every
 * one of them at each of these points, so a new one needs no change to the game itself.
 */
export abstract class Rule {
  constructor(protected readonly game: Game) {}

  /** Before you, the enemies and the cores are placed. */
  begin(): void {}
  /** What you pressed, as this lets it through. */
  control(cmd: number): number {
    return cmd;
  }
  /** True if everything stands still this tick. */
  stops(_cmd: number): boolean {
    return false;
  }
  adjust(build: Build): Build {
    return build;
  }
  /** After you have moved yourself. */
  drag(_p: Player): void {}
  /** Once per tick, after everything has moved. */
  step(): void {}

  /** Somewhere for the next core, or null for anywhere. */
  coreSpot(): [number, number] | null {
    return null;
  }
  /** Whether a core could be here. */
  coreFits(_x: number, _y: number): boolean {
    return true;
  }
  dress(_core: Core): void {}
  /** You smashed one. */
  smashed(_core: Core): void {}
  killed(_ghost: Ghost): void {}

  /** What a Thief would rather have than a core. */
  loot(): { x: number; y: number } | null {
    return null;
  }
  carried(_ghost: Ghost): void {}
  /** A Thief died or got away with something. */
  lost(_ghost: Ghost): void {}

  /** A bullet has just moved. Returns any it has split into. */
  meets(_b: Bullet): Bullet[] {
    return [];
  }
  /** Where an enemy should head for to get there, if not straight at it. */
  route(_from: Spot, _to: Spot): Spot | null {
    return null;
  }

  /** Places where nothing should appear. */
  avoids(_x: number, _y: number): boolean {
    return false;
  }
  /** Whether you can see this far. */
  sees(_x: number, _y: number): boolean {
    return true;
  }
  /** Everything that could make two runs differ. */
  state(): number[] {
    return [];
  }
}

export abstract class Twist extends Rule {
  abstract readonly id: TwistId;
}

export abstract class Place extends Rule {
  abstract readonly id: ArenaId;
}
