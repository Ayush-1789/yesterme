import type { TwistId } from '../config/twists';
import type { Build } from './build';
import type { Core, Game, Ghost, Player } from './game';

/**
 * A rule that holds for one round. The game asks every active twist at each of these
 * points, so a new twist needs no change to the game itself.
 */
export abstract class Twist {
  abstract readonly id: TwistId;
  constructor(protected readonly game: Game) {}

  /** Before you, the enemies and the cores are placed. */
  begin(): void {}
  /** What you pressed, as this twist lets it through. */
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
