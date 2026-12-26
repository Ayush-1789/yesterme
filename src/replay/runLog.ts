import { RULES_VERSION } from '../config/balance';
import type { ArenaId } from '../config/arenas';
import type { DailyRuleId } from '../config/daily';
import type { DifficultyId } from '../config/difficulty';
import type { ModeId } from '../config/modes';
import type { BoosterId } from '../config/shop';
import { FIRST_SHIP, type ShipId } from '../config/ships';
import type { TwistId } from '../config/twists';
import type { UpgradeId } from '../config/upgrades';
import { FIRST_WEAPON, type WeaponId } from '../config/weapons';
import { Game, type Loadout } from '../sim/game';

export type Extra = 'heart' | 'reroll';

export interface RoundLog {
  /** Upgrade taken just before this round. */
  pick: UpgradeId | null;
  /** Round of the ghost erased just before this round, after beating a boss. */
  erase: number | null;
  /** Which of the two twists on offer was chosen. Null outside Twist mode. */
  twist: number | null;
  /** What was used between this round and the next, in order: a new hand may depend on your hearts. */
  extras: Extra[];
  /** One packed command per tick. */
  commands: number[];
}

/** Everything needed to re-run a whole run: the source of truth for scores. */
export interface RunLog {
  rules: number;
  seed: number;
  difficulty: DifficultyId;
  mode: ModeId;
  ship: ShipId;
  booster: BoosterId | null;
  /** The one an Obsession run is about. */
  twist: TwistId | null;
  arena: ArenaId | null;
  /** What was different in a daily challenge. */
  rule: DailyRuleId | null;
  weapon: WeaponId;
  rounds: RoundLog[];
  banked: boolean;
}

export const createRunLog = (
  seed: number, difficulty: DifficultyId = 'medium', mode: ModeId = 'classic',
  { ship = FIRST_SHIP, booster = null, twist = null, arena = null, rule = null, weapon = FIRST_WEAPON }: Partial<Loadout> = {},
): RunLog => ({
  rules: RULES_VERSION, seed, difficulty, mode, ship, booster, twist, arena, rule, weapon,
  rounds: [{ pick: null, erase: null, twist: null, extras: [], commands: [] }], banked: false,
});

export const recordCommand = (log: RunLog, cmd: number): void => {
  log.rounds[log.rounds.length - 1]!.commands.push(cmd);
};

export const recordRound = (
  log: RunLog, pick: UpgradeId | null, erase: number | null = null,
): void => {
  log.rounds.push({ pick, erase, twist: null, extras: [], commands: [] });
};

export const recordExtra = (log: RunLog, extra: Extra): void => {
  log.rounds[log.rounds.length - 1]!.extras.push(extra);
};

/** For the round that is about to start. */
export const recordTwist = (log: RunLog, choice: number): void => {
  log.rounds[log.rounds.length - 1]!.twist = choice;
};

/** Re-runs a log from scratch. Throws if the log is not a legal run. */
export function replayRun(log: RunLog, onTick?: (game: Game) => void): Game {
  if (log.rules !== RULES_VERSION) throw new Error(`Log uses rules v${log.rules}`);
  const game = new Game(log.seed, log.difficulty, log.mode, log);
  log.rounds.forEach((round, i) => {
    if (i > 0) game.nextRound(round.pick, round.erase);
    if (round.twist !== null) game.chooseTwist(round.twist);
    for (const cmd of round.commands) {
      game.step(cmd);
      onTick?.(game);
    }
    for (const extra of round.extras) {
      if (extra === 'heart') game.buyHeart();
      else game.reroll();
    }
  });
  if (log.banked) game.bank();
  return game;
}

/** Fingerprint of the full game state. Any single-bit difference changes it. */
export function hashGame(game: Game): number {
  const view = new DataView(new ArrayBuffer(8));
  let h = 0x811c9dc5;
  const add = (v: number) => {
    view.setFloat64(0, v);
    h = Math.imul(h ^ view.getUint32(0), 0x01000193);
    h = Math.imul(h ^ view.getUint32(4), 0x01000193);
    h ^= h >>> 15;
  };
  const addText = (s: string) => {
    for (let i = 0; i < s.length; i++) add(s.charCodeAt(i));
  };
  const p = game.player;
  addText(`${game.status}|${p.upgrades.join()}|${game.offers.join()}`);
  [
    game.round, game.tick, game.ghostTime, game.slowTicks, game.slowCooldown,
    game.progress, game.score, game.charge, game.won ? 1 : 0, game.mustErase ? 1 : 0, game.rng.state,
    p.x, p.y, p.aim, p.hearts, p.fireCooldown, p.dashTicks, p.dashCooldown, p.invuln, p.guard ? 1 : 0,
    p.guardIn, p.recharges, p.rage, p.bladesOut, p.chained, p.pushX, p.pushY, p.sway, p.shots, p.heat,
    p.stormIn, p.haste, p.wind, ...game.hands.state(), ...game.turned, game.hunted, game.nextArrival, game.arrivals.length, game.twin?.x ?? -1,
    game.streak, game.ultimateLeft, game.decoy?.x ?? -1, game.decoy?.y ?? -1, game.depth, game.crowd?.size ?? 0, game.clock, ...game.coresDue, ...game.drops.state(),
    game.laws.hostilePace, ...Object.values(game.field), ...game.rules.flatMap((t) => t.state()),
  ].forEach(add);
  addText(game.twistOffers.join());
  const { boss } = game;
  if (boss) {
    [
      boss.moveCount, boss.moveStart, boss.orbit, boss.chargeAim, boss.stunnedAt, ...boss.spots.flatMap((s) => [s.x, s.y]),
      boss.active?.round ?? -1, boss.turnEnds, boss.lastShot, boss.lastTurn, boss.exposedAt,
      boss.shadowTime, boss.extraTicks, boss.outro,
      boss.defeated ? 1 : 0, ...(boss.titan?.state() ?? []),
    ].forEach(add);
  }
  for (const g of game.ghosts) {
    [
      g.round, g.x, g.y, g.aim, g.hp, g.bladeReady, g.guard ? 1 : 0, g.guardIn, g.recharges, g.rage,
      g.bladesOut, g.chained, g.beamReady, g.offX, g.offY, g.pushX, g.pushY, g.npc?.left ?? 0,
      g.npc?.phase.length ?? 0, g.npc?.carrying?.length ?? 0, g.npc?.shield ?? 0, g.ally, g.friend ? 1 : 0,
    ].forEach(add);
  }
  for (const b of game.bullets) {
    [
      b.x, b.y, b.vx, b.vy, b.ticksLeft, b.hostile ? 1 : 0, b.damage, b.bounces,
      b.pierced?.length ?? -1, b.nearMiss.length, b.radius, b.flown, b.split ? 1 : 0, b.returns ? 1 : 0,
      b.blade ? 1 : 0, b.pace, b.wild ? 1 : 0, b.warped ? 1 : 0, b.back ? 1 : 0, b.thrown ? 1 : 0,
    ].forEach(add);
  }
  for (const b of game.bombs) {
    [b.kind.length, b.x, b.y, b.owner, b.radius, b.count, b.homes ? 1 : 0, b.age, b.fuse ?? -1].forEach(add);
  }
  for (const b of game.beams) [b.x, b.y, b.aim, b.owner, b.fuse].forEach(add);
  for (const c of game.cores) [c.x, c.y, c.hp, c.bladeReady, c.team ?? -1, c.extra ? 1 : 0, c.fake ?? -1].forEach(add);
  return h >>> 0;
}
