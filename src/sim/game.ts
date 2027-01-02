import {
  ARENA, BOSS, BULLET, COMBO, CORE, GHOST, NEAR_MISS_MARGIN, OPENING, PLAYER, PRESSURE, PUSH, ROUND, SCORE, STREAK,
  SWAP, ULTIMATE, UPGRADE,
  type BossMove,
} from '../config/balance';
import { ARENAS, ARENA_IDS, type ArenaId } from '../config/arenas';
import { RUSH, TITAN, TITANS, TITAN_IDS, type TitanId } from '../config/bosses';
import { dailyRule, type DailyRule, type DailyRuleId } from '../config/daily';
import { DIFFICULTIES, bossTicksOn, quotaOn, type Difficulty, type DifficultyId } from '../config/difficulty';
import { BRAIN, CROWD } from '../config/enemies';
import { MODES, endlessCrowd, type Crowd, type Mode, type ModeId } from '../config/modes';
import { DROP, type DropId } from '../config/drops';
import { FRIEND, GRAB } from '../config/grab';
import { SHIPS, type ShipId, type ShipModel, type UltimateId } from '../config/ships';
import { WIDE_OFFERS, type BoosterId } from '../config/shop';
import type { SurpriseId } from '../config/surprises';
import {
  TWIST, isGhostRound, offerTwists, payOf, twistCrowd, twistOf, type TwistId, type TwistPick,
} from '../config/twists';
import { MAX_LEVEL, UPGRADES, levelOf, type UpgradeId } from '../config/upgrades';
import { FIRST_WEAPON, WEAPON, WEAPONS, type WeaponId } from '../config/weapons';
import {
  TRACK_BEAM, TRACK_DASHING, TRACK_DASH_END, TRACK_DASH_START, TRACK_FIRED, TRACK_STORM, TRACK_THROW, TRACK_ULTIMATE,
  createTrack, cut, dashBack, extend, flyBack, type Track,
} from '../replay/track';
import { createArena } from './arenas';
import { Drops } from './drops';
import { createTitan, type Titan } from './bosses';
import { buildOf, type Build } from './build';
import { BTN, commandAim } from './command';
import {
  announceNew, beginCrowd, blocksFront, enemyKilled, stepEnemies, stunHunters, wearShield, type Arrival, type Npc,
} from './enemies';
import { Hands } from './grab';
import {
  AIM_STEPS, Rng, aimAlong, clamp, cosAim, dist2, sinAim, streamSeed, touching, turnAim,
} from './math';
import { Surprises } from './surprises';
import type { Place, Rule, Twist } from './twist';
import { createTwist } from './twists';
import { endUltimate, startUltimate, stepAllies } from './ultimates';

interface Spot { x: number; y: number }

/** What you and your ghosts have in common: enough for the upgrades to work on either. */
export interface Ship {
  x: number;
  y: number;
  aim: number;
  build: Build;
  /** From the Shield upgrade: the next hit does nothing but use this up. */
  guard: boolean;
  /** Ticks until a broken shield is back, or 0, and how often that can still happen. */
  guardIn: number;
  recharges: number;
  /** Ticks left of Last stand. */
  rage: number;
  /** Ticks until blades hurled by Buzzsaw are back. */
  bladesOut: number;
  /** Mines the current dash has set off, for Chain reaction. */
  chained: number;
}

const newShip = (build: Build): Ship => ({
  x: 0, y: 0, aim: 0, build, guard: build.shield, guardIn: 0, recharges: build.shieldRecharges ? 1 : 0,
  rage: 0, bladesOut: 0, chained: 0,
});

export interface Player extends Ship {
  hearts: number;
  fireCooldown: number;
  dashTicks: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
  invuln: number;
  /** Speed you are being pushed at, by recoil, a broken shield or a mine. */
  pushX: number;
  pushY: number;
  /** How far recoil has thrown your aim off, in aim steps. */
  sway: number;
  /** Shots this round. Decides when a beam is due and which way recoil goes. */
  shots: number;
  /** Ticks you have kept firing. */
  heat: number;
  /** Ticks a Charge beam has been charging, and where you aimed while it did. */
  wind: number;
  windAim: number;
  /** Ticks until Bullet storm is ready. */
  stormIn: number;
  /** Ticks left of the speed from a kill. */
  haste: number;
  /** In the order you picked them. Repeats are levels, and the first is your Origin. */
  upgrades: UpgradeId[];
}

/**
 * A ghost replays its track around the arena. In boss rounds the same recordings
 * become selves that circle a shared heart instead.
 */
export interface Ghost extends Ship {
  /** 'npc' is flown by the computer, 'double' by a twist, and 'titan' is a piece of a boss of its own kind. */
  role: 'ghost' | 'self' | 'heart' | 'shadow' | 'npc' | 'double' | 'titan';
  /** Round it was recorded in. 0 for the heart, and below 0 one of OWNER in enemies.ts. */
  round: number;
  npc: Npc | null;
  track: Track | null;
  radius: number;
  maxHp: number;
  /** Blocks all damage. The heart is shielded until every self is broken. */
  shielded: boolean;
  /** Passing through on its way somewhere: touching it is harmless. */
  flying: boolean;
  dashing: boolean;
  hp: number;
  alive: boolean;
  /** Tick from which your blade can cut this again. */
  bladeReady: number;
  /** Ticks for which it is on your side, by Betrayal. */
  ally: number;
  /** On your side for the whole round, because you turned it in the last one. */
  friend: boolean;
  /** Ghost time from which it can fire another beam. */
  beamReady: number;
  /** How far it has been pushed off its path, and how fast it is moving off it. */
  offX: number;
  offY: number;
  pushX: number;
  pushY: number;
  /** How it moved in the last tick, for aiming ahead of it. */
  vx: number;
  vy: number;
  /** Behind a shield all around it, except here. In aim steps. */
  gap: number | null;
}

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  ticksLeft: number;
  hostile: boolean;
  /** Round of the ghost that fired it. 0 for you, or for the heart if hostile. */
  owner: number;
  damage: number;
  radius: number;
  /** Of the ship that fired it: says how it bounces, pierces and turns. */
  build: Build;
  bounces: number;
  /** Ticks in the air so far. */
  flown: number;
  /** Has already split in a bounce, for Pinball. */
  split: boolean;
  /** Will turn around at the end of its range, for Boomerang. */
  returns: boolean;
  /** Where it was fired, which is where it returns to. */
  homeX: number;
  homeY: number;
  /** A hurled blade, for Buzzsaw. */
  blade: boolean;
  /** Times the usual speed. */
  pace: number;
  /** One of yours that can hit you too, for Double bounce. */
  wild: boolean;
  /** Fired by your twin. */
  twin: boolean;
  /** Has been through a wormhole. */
  warped: boolean;
  /** Piercing bullets remember their targets, so each is hit once. Null: does not pierce. */
  pierced: (Ghost | Core)[] | null;
  /** Hostile bullets only: closed in on you, then passed without hitting. */
  nearMiss: 'none' | 'closing' | 'counted';
  /** A Boomerang blade belongs to whoever threw it, and that is where it returns to. */
  from: Ship | null;
  /** On its way there. */
  back: boolean;
  /** Goes out once more when it arrives. */
  again: boolean;
  /** You caught it and threw it. */
  thrown: boolean;
}

export interface Core {
  x: number;
  y: number;
  hp: number;
  bornTick: number;
  bladeReady: number;
  /** With Twins: 0 is for you to smash and 1 for your twin. */
  team?: 0 | 1;
  /** On top of the usual number, so no other takes its place. */
  extra?: boolean;
  /** Looks almost like one, but bursts when hit: ticks until it does, or Infinity while nobody has. */
  fake?: number;
}

/** A mine, or something that happens after a warning. Storms and saws let bullets fly. */
export interface Bomb {
  kind: 'mine' | 'blast' | 'ultimate' | 'storm' | 'saws';
  x: number;
  y: number;
  /** Round of the ghost that left it, or 0 for yours. */
  owner: number;
  radius: number;
  damage: number;
  /** Bullets it lets fly. */
  count: number;
  /** Follows its targets, for Time bomb. */
  homes: boolean;
  /** Pulls its targets in. */
  pulls: boolean;
  age: number;
  /** Ticks until it explodes, or null while a mine waits to be triggered. */
  fuse: number | null;
  /** What the fuse started at. */
  fuseFrom: number;
  /** Part of the arena: it waits for as long as it takes. */
  lasting: boolean;
}

/** A Railgun beam on its way: ghosts show the line before it fires. */
export interface Beam {
  x: number;
  y: number;
  aim: number;
  owner: number;
  fuse: number;
  /** How far it goes, and how wide it is to either side. */
  reach: number;
  radius: number;
  /** Of yours only. Those of ghosts cost a heart. */
  damage: number;
}

export interface Boss {
  /** One of its own kind, which does all of its own fighting. Then heart is just the first piece of it. */
  titan: Titan | null;
  heart: Ghost;
  selves: Ghost[];
  shadow: Ghost | null;
  move: BossMove;
  /** Counts moves, to know which comes next. */
  moveCount: number;
  /** Ghost time at which the current move began. */
  moveStart: number;
  /** Rotation of the selves around the heart, in aim steps. */
  orbit: number;
  /** Direction of the charge. */
  chargeAim: number;
  /** Ghost time at which a charge hit the wall, or -1. */
  stunnedAt: number;
  /** Where each self stays during a scatter. */
  spots: Spot[];
  /** The self whose turn it is to attack. */
  active: Ghost | null;
  turnEnds: number;
  lastShot: number;
  /** Index of the self that went last. */
  lastTurn: number;
  /** Ghost time at which the heart lost its shield, or -1. */
  exposedAt: number;
  /** Position in the recording of this very fight that the shadow is replaying. */
  shadowTime: number;
  shadowSeen: number;
  extraTicks: number;
  defeated: boolean;
  /** Ticks left between the killing blow and the end of the round. */
  outro: number;
}

/** What last cost you a heart. Owner is a ghost's round, 0 for the heart, -1 for the shadow. */
export interface Hurt {
  how: 'bullet' | 'touch' | 'blade' | 'time' | 'beam' | Bomb['kind']
    | 'hand' | 'embers' | 'grinder' | 'walls' | 'laser' | 'lava' | 'hole' | 'spikes' | 'hotCore' | 'own' | 'rival' | 'meteor';
  owner: number;
}

/** What twists change for a round. Each round starts from these again. */
const LAWS = {
  /** Times the speed of everything shot at you. */
  hostilePace: 1,
  /** Every bullet bounces this often, slows down, and then hits you whoever fired it. */
  bounces: 0,
  /** Killing a ghost puts you where it was. */
  swaps: false,
  /** Ghosts fly their recordings backwards. */
  backwards: false,
  /** The quota is not yours to meet but your rival's, and you must prevent it. */
  reversed: false,
  /** Owner of the bullets that smash cores before you can. 0: nobody. */
  rival: 0,
};

/** Totals for the end screen. Nothing in the rules depends on them. */
export interface Stats {
  cores: number;
  ghosts: number;
  nearMisses: number;
  bosses: number;
  /** Most close dodges in a row. */
  streak: number;
  /** Points earned in each round so far. */
  roundScores: number[];
}

/**
 * roundOver waits for nextRound() or bank(), and choosing for chooseTwist(). The last two
 * end the run.
 */
export type Status = 'choosing' | 'playing' | 'roundOver' | 'dead' | 'banked';

/** Things that happened during the last step, for effects and sound. */
export type GameEvent =
  | { type: 'shot'; x: number; y: number; aim: number; hostile: boolean; weapon?: WeaponId }
  | { type: 'explosion'; x: number; y: number; radius: number; hostile: boolean }
  /** charged: from a Charge beam, which fires far more often than a Railgun. */
  | { type: 'beam'; x: number; y: number; aim: number; hostile: boolean; reach: number; radius: number; charged: boolean }
  | { type: 'surprise'; kind: SurpriseId; x: number; y: number }
  /** A core that burst because nobody smashed it, or a fake one because somebody hit it. */
  | { type: 'coreBurst'; x: number; y: number; fake: boolean }
  /** You broke the marked one in time. */
  | { type: 'bounty'; x: number; y: number; worth: number }
  /** You broke this ghost with a bullet you caught. */
  | { type: 'turned'; x: number; y: number; round: number }
  /** You took the place of a ghost you broke. */
  | { type: 'swap'; x: number; y: number; fromX: number; fromY: number }
  /** For the shield, round 0 is you. */
  | { type: 'ghostKilled'; x: number; y: number; round: number; worth: number }
  /** The front shield of a Shielder takes a hit. left: the share of it that still holds. */
  | { type: 'shieldWorn'; x: number; y: number; round: number; left: number }
  /** Something wild has landed, or is yours for a while. */
  | { type: 'dropped' | 'powerUp'; kind: DropId; x: number; y: number }
  | { type: 'arrived' | 'ghostHit' | 'shieldBroken' | 'shieldBack'; x: number; y: number; round: number }
  | {
      type: 'dash' | 'bounce' | 'mineDropped' | 'mineTriggered' | 'coreHit' | 'coreSmashed'
        | 'playerHit' | 'nearMiss' | 'blocked' | 'bossExposed' | 'bossKilled'
        | 'bossRam' | 'bossStunned' | 'shadowRises' | 'charging'
        /** A Thief took a core, or got away with it. */
        | 'grabbed' | 'stolen'
        /** A core is gone and nobody gets it, or your rival does. */
        | 'coreLost' | 'coreTaken'
        /** The clock hands turn around. */
        | 'strike'
        /** The Hunter ran into a mine. */
        | 'stunned'
        /** You have your bullet or your hot core back. */
        | 'caught'
        /** What your ultimate did wears off. */
        | 'ultimateOver' | 'powerOver'
        /** Reaching for bullets, getting hold of one, and letting go. */
        | 'reach' | 'caughtBullet' | 'thrown'
        /** Lightning, and everything falling the other way. */
        | 'lightning' | 'flip';
      x: number;
      y: number;
    }
  | { type: 'ultimate'; kind: UltimateId; x: number; y: number }
  /** Another step up in what close dodges in a row are worth, as a share of all points. */
  | { type: 'streak'; x: number; y: number; bonus: number }
  | { type: 'bossMove'; move: BossMove; x: number; y: number }
  /** A piece of a boss breaks, but not the last. */
  | { type: 'bossPiece'; x: number; y: number; round: number }
  | { type: 'bulletTime' | 'ultimateReady' | 'quotaMet' | 'quotaMissed' | 'pressure' };

/** What you bring along from outside the run. */
export interface Loadout {
  ship: ShipId;
  booster: BoosterId | null;
  /** The one an Obsession run is about. */
  twist: TwistId | null;
  /** Where Classic is played. Null: the plain arena. */
  arena: ArenaId | null;
  /** What is different in a daily challenge. */
  rule: DailyRuleId | null;
  weapon: WeaponId;
}

const DIAGONAL = 0.7071067811865476;

const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.5], [0.12, 0.18], [0.88, 0.82], [0.88, 0.18], [0.12, 0.82],
  [0.5, 0.14], [0.5, 0.86], [0.1, 0.5], [0.9, 0.5],
];

/** Purposes for streamSeed. */
const STREAM = { round: 1, offers: 2, twists: 3, crowd: 4, reroll: 5, arenas: 6, titans: 7, drops: 8, surprises: 9 } as const;

const PLAIN = buildOf([]);

/** With a twist, at most this many of your ghosts at once. */
const TWIST_GHOSTS = 6;

/** Backwards, a dash ends where it began. Its bullets are up to the Rewind twist. */
const rewound = (flags: number): number => dashBack(flags & ~(TRACK_FIRED | TRACK_BEAM | TRACK_STORM | TRACK_THROW));

/** Whether you were somewhere else a tick later, through a wormhole or by taking a ghost's place. */
const leaps = (t: Readonly<Track>, a: number, b: number): boolean =>
  dist2(t.x[a]!, t.y[a]!, t.x[b]!, t.y[b]!) > 60 * 60;

/** A point on the way from one tick to the next. There is none if you leapt. */
const between = (v: Float64Array, a: number, b: number, part: number, leap: boolean): number =>
  (leap ? v[a]! : v[a]! + (v[b]! - v[a]!) * part);

const smashes = (twin: boolean, c: Core): boolean => c.team === undefined || (c.team === 1) === twin;

/** Which way each shot's recoil throws your aim. Uneven, so you cannot just lean against it. */
const SWAY = [1, -1, -0.6, 1, 0.5, -1, 0.8, -0.7] as const;

/** Direction of one of so many blades, in aim steps, after this many ticks of its owner's time. */
export const bladeAngle = (time: number, i = 0, blades = 1): number =>
  Math.floor(time * UPGRADE.orbital.stepsPerTick + (i * AIM_STEPS) / blades) & (AIM_STEPS - 1);

export class Game {
  /** Starts afresh each round, so what happened before cannot change what comes next. */
  rng!: Rng;
  round = 1;
  /** Ticks completed in the current round. */
  tick = 0;
  /** How far ghosts are through their recordings. Falls behind tick in bullet time. */
  ghostTime = 0;
  /** Speed of ghosts and everything they own: 1, or less in bullet time. */
  rate = 1;
  status: Status = 'playing';
  /** Counts towards the quota: smashed cores plus the value of killed ghosts. */
  progress = 0;
  score = 0;
  /** Saved up for the ultimate. Carries over between rounds. */
  charge = 0;
  /** Whether the last finished round was met: quota reached, or boss beaten. */
  met = false;
  /** Beat the final boss. */
  won = false;
  /** After a beaten boss, nextRound() must name one ghost to erase. */
  mustErase = false;
  boss: Boss | null = null;
  lastHurt: Hurt | null = null;
  readonly stats: Stats = { cores: 0, ghosts: 0, nearMisses: 0, bosses: 0, streak: 0, roundScores: [] };
  /** Upgrades to choose from while roundOver. Empty if the quota was missed. */
  offers: UpgradeId[] = [];
  player: Player;
  ghosts: Ghost[] = [];
  bullets: Bullet[] = [];
  bombs: Bomb[] = [];
  beams: Beam[] = [];
  cores: Core[] = [];
  events: GameEvent[] = [];
  /** Finished rounds, oldest first. */
  tracks: Track[] = [];
  slowTicks = 0;
  slowCooldown = 0;
  protected lastTrackTick = -1;
  /** Your round so far. Becomes a ghost, or in a boss round feeds the shadow. */
  protected recording!: Track;
  /** While your ultimate kills: that must not refill it. */
  unleashing = false;
  /** Ticks left of an ultimate that lasts. Nothing charges the next one meanwhile. */
  ultimateLeft = 0;
  decoy: { x: number; y: number } | null = null;
  /** Power drops: the one lying around and the one you have. */
  readonly drops = new Drops(this);
  /** What you do with bullets shot at you, besides dodging. */
  readonly hands = new Hands(this);
  /** Rounds of the ghosts you turned in this round. They fly the next one on your side. */
  turned: number[] = [];
  /** Ticks of play so far, over all rounds. What counts in Boss Rush. */
  clock = 0;
  /** Close dodges since you last lost a heart. */
  streak = 0;
  readonly model: ShipModel;
  readonly booster: BoosterId | null;
  /** What an Obsession run is about. */
  readonly obsession: TwistId | null;
  private rerolled = false;
  /** You bought one this run. */
  boughtHeart = false;
  /** Without a clock: tick at which this stretch began, and how often you were rushed since. */
  private stretchStart = 0;
  private rushed = 0;
  /** Without a clock: how far the recording was at each upgrade since the last boss. */
  private marks: { at: number; round: number; upgrades: UpgradeId[] }[] = [];
  /** Without a clock: cores this run, kills included. */
  depth = 0;
  readonly difficulty: Difficulty;
  readonly mode: Mode;

  /** Twist mode: the choices for this round, while choosing, and everything chosen so far. */
  twistOffers: TwistPick[] = [];
  usedTwists: TwistId[] = [];
  /** The ones that hold this round. */
  twists: Twist[] = [];
  /** Where you are, if that is not the plain arena. */
  arena: Place | null = null;
  /** What may happen in the middle of this round. */
  surprises: Surprises | null = null;
  /** What this run has had of that. */
  surprised: SurpriseId[] = [];
  /** Ticks until each core that is still to come. */
  coresDue: number[] = [];
  /** What the daily challenge changes. */
  readonly special: DailyRule | null;
  /** What you chose to shoot with. A twist can keep you from using it. */
  readonly chosen: WeaponId;
  /** The arena of a whole Classic run. */
  readonly picked: ArenaId | null;
  laws = { ...LAWS };
  /** Where everything has to stay. Smaller than the arena if walls close in. */
  field: { x0: number; y0: number; x1: number; y1: number } = { x0: 0, y0: 0, x1: ARENA.w, y1: ARENA.h };
  /** Your mirrored second ship, with Twins. */
  twin: Ship | null = null;
  /** Speed of what is yours: 1, or 0 while time is frozen. */
  ownRate = 1;
  /** You moved by dashing this tick. */
  dashed = false;
  /** How much you have angered the Hunter. */
  hunted = 0;
  /** Who turns up this round, who is about to, and ticks until the next. */
  crowd: Crowd | null = null;
  arrivals: Arrival[] = [];
  nextArrival = 0;
  private fitted = new Map<Build, Build>();

  constructor(
    readonly seed: number, difficulty: DifficultyId = 'medium', mode: ModeId = 'classic', loadout: Partial<Loadout> = {},
  ) {
    this.difficulty = DIFFICULTIES[difficulty];
    this.mode = MODES[mode];
    this.model = SHIPS[loadout.ship ?? 'dart'];
    this.booster = loadout.booster ?? null;
    this.chosen = loadout.weapon ?? FIRST_WEAPON;
    this.obsession = mode === 'obsession' ? loadout.twist ?? 'blackout' : null;
    this.special = loadout.rule ? dailyRule(loadout.rule) : null;
    this.picked = mode === 'classic' ? this.special?.arena ?? loadout.arena ?? null : null;
    if (this.booster === 'headStart') this.charge = ULTIMATE.charge;
    this.player = {
      ...newShip(PLAIN), hearts: this.maxHearts, fireCooldown: 0, dashTicks: 0, dashCooldown: 0,
      dashX: 0, dashY: 0, invuln: 0, pushX: 0, pushY: 0, sway: 0, shots: 0, heat: 0, wind: 0, windAim: 0, stormIn: 0,
      haste: 0, upgrades: [...(this.special?.start ?? [])],
    };
    this.openRound();
  }

  /** Everything that holds this round: the arena and the twists. */
  get rules(): readonly Rule[] {
    if (!this.arena && !this.surprises) return this.twists;
    return [...(this.arena ? [this.arena] : []), ...this.twists, ...(this.surprises ? [this.surprises] : [])];
  }

  /** What you shoot with this round. */
  get weapon(): WeaponId {
    return this.twists.some((t) => twistOf(t.id).ownWeapon) ? FIRST_WEAPON : this.chosen;
  }

  /** You, with everything you picked, before a twist has its say. */
  private get ownBuild(): Build {
    return buildOf(this.player.upgrades, this.model.id, this.weapon);
  }

  /** Upgrades that would do nothing in this run. */
  get useless(): readonly UpgradeId[] {
    const info = this.obsession && twistOf(this.obsession);
    return [...(info?.useless ?? []), ...(info?.ownWeapon ? [] : WEAPONS[this.chosen].useless)];
  }

  get maxHearts(): number {
    return this.special?.hearts ?? PLAYER.hearts;
  }

  get quota(): number {
    if (this.laws.reversed) {
      // It is the other way around here, so a higher one makes it easier.
      return Math.round(TWIST.reversal.quota(this.round) / this.difficulty.quotaScale);
    }
    const share = this.twists.reduce((q, t) => q * (twistOf(t.id).quota ?? 1), 1);
    return quotaOn(this.difficulty, this.round, this.mode, share);
  }

  /** The quota of another round, as far as it is known. */
  quotaOf(round: number): number {
    const share = this.obsession ? twistOf(this.obsession).quota ?? 1 : 1;
    return quotaOn(this.difficulty, round, this.mode, share);
  }

  get roundTicks(): number {
    if (!this.mode.timed) return Infinity;
    return this.boss
      ? (this.boss.titan ? TITAN.roundTicks + this.difficulty.bossExtraTicks : bossTicksOn(this.difficulty, this.tracks.length))
        + this.boss.extraTicks
      : (this.opens && OPENING.ticks[this.round - 1]) || ROUND.ticks;
  }

  /** One of the first rounds, with fewer cores. */
  protected get opens(): boolean {
    return !!this.mode.opens && this.round <= OPENING.through;
  }

  /** How many cores there should be. */
  get coresOut(): number {
    return this.opens ? OPENING.onScreen : CORE.onScreen;
  }

  /** Your own path in the current round, valid up to tick. */
  get path(): Readonly<Track> {
    return this.recording;
  }

  get multiplier(): number {
    return this.multiplierOf(this.round) * payOf(this.twists.map((t) => t.id))
      * (this.arena ? ARENAS[this.arena.id].pay : 1);
  }

  /** What your streak adds to all points, as a share. */
  get streakBonus(): number {
    return Math.min(STREAK.most, Math.floor(this.streak / STREAK.every) * STREAK.bonus);
  }

  /** Time stop: only you move. */
  get stopped(): boolean {
    return this.model.ultimate === 'stop' && this.ultimateLeft > 0;
  }

  /** Whether your own ghosts are the enemy in a round. */
  bringsGhosts(round: number): boolean {
    if (this.obsession) return twistOf(this.obsession).ghosts;
    return this.mode.id === 'classic' || (this.mode.id === 'twist' && isGhostRound(round));
  }

  /**
   * Where a round is played. Bosses clear the arena. Endless moves on after each of them,
   * and Obsession in rounds 4 and 7.
   */
  arenaOf(round: number): ArenaId | null {
    if (this.mode.isBoss(round)) return null;
    if (this.mode.id === 'classic') return this.picked;
    if (this.mode.id === 'twist') return null;
    const { obsession } = this;
    const open = ARENA_IDS.filter((id) => !obsession || !ARENAS[id].clashes.includes(obsession));
    const chapter = obsession ? Math.floor((round - 1) / 3) : Math.floor((round - 1) / ROUND.bossEvery);
    if (chapter === 0 || open.length === 0) return null;
    return this.shuffled(open, STREAM.arenas)[(chapter - 1) % open.length]!;
  }

  /** The boss of a round, if it is not made of your ghosts. In Endless the two kinds take turns. */
  titanOf(round: number): TitanId | null {
    if (!this.mode.isBoss(round)) return null;
    const all = this.shuffled(TITAN_IDS, STREAM.titans);
    if (this.mode.id === 'twist') return all[0]!;
    if (this.mode.id === 'rush') return all[(round - 1) % all.length]!;
    const nth = round / ROUND.bossEvery - 1;
    return this.mode.id === 'endless' && nth % 2 === 0 ? all[(nth / 2) % all.length]! : null;
  }

  /** The same order for everyone on this seed. */
  private shuffled<T>(items: readonly T[], stream: number): T[] {
    const rng = new Rng(streamSeed(this.seed, 0, stream));
    const pool = [...items];
    const order: T[] = [];
    while (pool.length > 0) order.push(...pool.splice(Math.floor(rng.next() * pool.length), 1));
    return order;
  }

  /** Without what a twist or an arena pays on top. */
  multiplierOf(round: number): number {
    return 1 + (round - 1) * SCORE.multiplierPerRound;
  }

  /** Who comes in a round, if that is known in advance: you can then see what you are risking. */
  crowdOf(round: number): Crowd | null {
    if (this.obsession) return this.twistedCrowd([this.obsession], round);
    if (this.mode.id !== 'endless' || this.mode.isBoss(round)) return null;
    const rng = new Rng(streamSeed(this.seed, round, STREAM.crowd));
    return this.fewer(endlessCrowd(round, () => rng.next()));
  }

  private fewer(crowd: Crowd): Crowd {
    return { ...crowd, size: Math.max(2, crowd.size - this.difficulty.fewerEnemies) };
  }

  /** Everything of yours that can be hit. */
  get bodies(): { x: number; y: number }[] {
    return this.twin ? [this.player, this.twin] : [this.player];
  }

  /** Whoever an enemy there goes for: you, your twin, or the fake you. */
  nearestBody(x: number, y: number): { x: number; y: number } {
    const { player: p, twin } = this;
    if (this.decoy) return this.decoy;
    return twin && dist2(x, y, twin.x, twin.y) < dist2(x, y, p.x, p.y) ? twin : p;
  }

  /** Where a ghost aims that would otherwise just repeat itself. */
  lured(g: { x: number; y: number }, aim: number): number {
    return this.decoy ? aimAlong(this.decoy.x - g.x, this.decoy.y - g.y) : aim;
  }

  avoids(x: number, y: number): boolean {
    return this.rules.some((t) => t.avoids(x, y));
  }

  /** Whether you can see that far. */
  sees(x: number, y: number): boolean {
    return this.rules.every((t) => t.sees(x, y));
  }

  loot(): { x: number; y: number } | null {
    for (const t of this.rules) {
      const loot = t.loot();
      if (loot) return loot;
    }
    return null;
  }

  carried(g: Ghost): void {
    for (const t of this.rules) t.carried(g);
  }

  /** A Thief no longer has what it was carrying. */
  lost(g: Ghost): void {
    for (const t of this.rules) t.lost(g);
    // It may have been one that nothing replaces.
    if (g.npc?.carrying === 'core' && this.cores.filter((c) => !c.extra).length + this.coresDue.length < this.coresOut) this.nextCore();
  }

  addTwin(): void {
    this.twin = newShip(this.player.build);
    this.mirrorTwin();
  }

  mirrorTwin(): void {
    const { twin, player: p } = this;
    if (!twin) return;
    twin.x = ARENA.w - p.x;
    twin.y = p.y;
    twin.aim = (AIM_STEPS / 2 - p.aim) & (AIM_STEPS - 1);
    twin.build = p.build;
  }

  /** What the score is worth if the run stands as it is now. */
  get finalScore(): number {
    return this.status === 'dead' ? Math.floor(this.score * SCORE.keptOnDeath) : this.score;
  }

  /**
   * Risk it. Takes one of the offers, or null when there are none, and the round of
   * the ghost to erase if mustErase is set.
   */
  nextRound(pick: UpgradeId | null = null, erase: number | null = null): void {
    if (this.status !== 'roundOver') throw new Error(`Cannot start a round while ${this.status}`);
    const legal = pick === null ? this.offers.length === 0 : this.offers.includes(pick);
    if (!legal) throw new Error(`Cannot pick ${pick} from [${this.offers.join()}]`);
    const legalErase = this.mustErase
      ? this.tracks.some((t) => t.round === erase)
      : erase === null;
    if (!legalErase) throw new Error(`Cannot erase ghost ${erase}`);
    this.tracks = this.tracks.filter((t) => t.round !== erase);
    this.mustErase = false;
    if (pick) {
      const first = !this.player.upgrades.includes(pick);
      for (let i = 0; i < (this.special?.levels ?? 1); i++) {
        if (levelOf(this.player.upgrades, pick) < MAX_LEVEL) this.player.upgrades.push(pick);
      }
      if (pick === 'glass' && first) this.player.hearts -= UPGRADE.glass.heartCost;
    }
    this.round++;
    this.openRound();
  }

  /** Twist mode: play this round with one of twistOffers. */
  chooseTwist(choice: number): void {
    const pick = this.twistOffers[choice];
    if (this.status !== 'choosing' || !pick) throw new Error(`Cannot choose twist ${choice} while ${this.status}`);
    this.usedTwists.push(...pick);
    this.twistOffers = [];
    this.beginRound(pick);
  }

  private openRound(): void {
    if (this.obsession) {
      this.beginRound(this.mode.isBoss(this.round) && twistOf(this.obsession).notForBoss ? [] : [this.obsession]);
      return;
    }
    if (!this.mode.timed && this.round > 1 && !this.boss && !this.mode.isBoss(this.round)) {
      this.carryOn();
      return;
    }
    if (this.mode.id !== 'twist') {
      this.beginRound();
      return;
    }
    const rng = new Rng(streamSeed(this.seed, this.round, STREAM.twists));
    this.twistOffers = offerTwists(this.round, this.usedTwists, () => rng.next());
    this.offers = [];
    this.status = 'choosing';
  }

  /** Whether the Reroll booster can still swap these offers. */
  get canReroll(): boolean {
    return this.booster === 'reroll' && !this.rerolled && this.status === 'roundOver' && this.offers.length > 0;
  }

  reroll(): void {
    if (!this.canReroll) throw new Error('Nothing to reroll');
    this.rerolled = true;
    this.offers = this.drawOffers(this.offers);
  }

  /** Down to your last heart after a round, and none bought yet. Paying for it is up to the shop. */
  get canBuyHeart(): boolean {
    return this.status === 'roundOver' && this.player.hearts === 1 && !this.boughtHeart;
  }

  buyHeart(): void {
    if (!this.canBuyHeart) throw new Error('No heart for sale');
    this.boughtHeart = true;
    this.player.hearts++;
  }

  /** End the run and keep the whole score. */
  bank(): void {
    if (this.status !== 'roundOver') throw new Error(`Cannot bank while ${this.status}`);
    this.offers = [];
    this.mustErase = false;
    this.status = 'banked';
  }

  step(cmd: number): void {
    if (this.status !== 'playing') throw new Error(`Cannot step while ${this.status}`);
    this.events = [];
    if (!this.boss?.defeated) this.clock++;
    if (this.ultimateLeft > 0 && --this.ultimateLeft === 0) endUltimate(this);
    if (this.slowCooldown > 0) this.slowCooldown--;
    this.rate = this.stopped ? 0 : this.slowTicks > 0 ? UPGRADE.bulletTime.rate : 1;
    if (this.slowTicks > 0 && !this.stopped) this.slowTicks--;
    this.ownRate = this.rules.some((t) => t.stops(cmd)) ? 0 : 1;
    this.rate *= this.ownRate;
    // Your ghosts stay in the list, but there is no end to the others.
    this.ghosts = this.ghosts.filter((g) => g.alive || (g.role !== 'npc' && g.role !== 'double' && g.role !== 'titan'));

    if (this.boss?.defeated) {
      // Nothing can take the win away during the outro.
      this.player.invuln = Math.max(this.player.invuln, 2);
      this.bullets = this.bullets.filter((b) => !b.hostile);
      this.bombs = this.bombs.filter((b) => b.owner === 0);
      this.beams = [];
      this.boss.outro--;
    }

    this.stepPlayer(cmd);
    if (this.canGrab) this.hands.step(cmd);
    for (const g of this.ghosts) if (g.alive) this.recover(g, g.round, this.rate);
    if (this.boss) this.stepBoss(this.boss);
    else this.stepGhosts();
    if (this.boss) this.flyFriends();
    stepEnemies(this);
    stepAllies(this);
    this.stepBombs();
    this.stepBeams();
    this.stepBullets();
    this.stepBlades();
    this.stepCores();
    if (!this.boss?.defeated) for (const t of this.rules) t.step();
    if (this.hasDrops) this.drops.step(cmd);
    this.checkContact();
    if (this.player.hearts <= 0) {
      this.status = 'dead';
      return;
    }
    this.tick++;
    if (!this.mode.timed) this.rush();
    const outroOver = this.boss?.defeated && this.boss.outro <= 0;
    const outrun = this.laws.reversed && this.progress >= this.quota;
    const goesOn = !this.mode.timed && !this.boss && this.progress >= this.quota;
    if (outroOver || outrun || goesOn || this.tick >= this.roundTicks) this.endRound();
  }

  /** Whether power drops turn up at all. */
  protected get hasDrops(): boolean {
    return true;
  }

  /** Whether you can catch bullets. The tutorial has enough to teach without it. */
  protected get canGrab(): boolean {
    return true;
  }

  /** Only in Twist, and bosses are surprise enough. */
  protected get hasSurprises(): boolean {
    return !this.boss && this.mode.id === 'twist';
  }

  /** Without a clock, this is what keeps you from waiting around. */
  private rush(): void {
    const since = this.tick - this.stretchStart;
    const { every, boss } = PRESSURE;
    const due = this.boss ? Math.floor((since - boss.after) / boss.every) + 1 : Math.floor(since / every);
    if (due <= this.rushed || this.boss?.defeated) return;
    this.rushed = due;
    if (this.boss) {
      if (due * boss.faster > boss.most) return;
      this.laws.hostilePace = 1 + due * boss.faster;
      if (due > 1) return; // said once
    } else if (this.crowd) {
      this.crowd = { ...this.crowd, size: this.crowd.size + 1, tough: this.crowd.tough + 1 };
    }
    this.events.push({ type: 'pressure' });
  }

  /** Without a clock: from one upgrade to the next, everything stays where it is. */
  private carryOn(): void {
    this.rng = new Rng(streamSeed(this.seed, this.round, STREAM.round));
    this.progress = 0;
    this.status = 'playing';
    this.offers = [];
    this.events = [];
    this.stretchStart = this.tick;
    this.rushed = 0;
    const p = this.player;
    p.build = this.ownBuild;
    p.guard = p.build.shield;
    p.guardIn = 0;
    p.recharges = p.build.shieldRecharges ? 1 : 0;
    p.invuln = Math.max(p.invuln, PLAYER.startInvulnTicks);
    this.crowd = this.crowdOf(this.round);
    announceNew(this);
  }

  private beginRound(twists: TwistPick = []): void {
    this.rng = new Rng(streamSeed(this.seed, this.round, STREAM.round));
    this.tick = 0;
    this.ghostTime = 0;
    this.lastTrackTick = -1;
    this.rate = 1;
    this.slowTicks = 0;
    this.slowCooldown = 0;
    this.progress = 0;
    this.status = 'playing';
    this.offers = [];
    this.bullets = [];
    this.bombs = [];
    this.beams = [];
    this.events = [];
    this.stretchStart = 0;
    this.rushed = 0;
    this.ultimateLeft = 0;
    this.decoy = null;
    this.laws = { ...LAWS, swaps: this.mode.id === 'classic' && this.round === SWAP.round };
    this.field = { x0: 0, y0: 0, x1: ARENA.w, y1: ARENA.h };
    this.twin = null;
    this.ownRate = 1;
    this.dashed = false;
    this.hunted = 0;
    this.fitted.clear();
    this.cores = [];
    this.coresDue = [];
    if (this.special?.hostilePace) this.laws.hostilePace = this.special.hostilePace;
    this.twists = twists.map((id) => createTwist(id, this));
    const arena = this.arenaOf(this.round);
    this.arena = arena && createArena(arena, this);
    this.hands.begin();
    if (!this.mode.timed && this.marks.length > 0) {
      // One long flight. Each self of the boss gets the last piece before one of its upgrades.
      const { marks, recording } = this;
      const recorded = marks[marks.length - 1]!.at;
      this.tracks = marks.map((m) => cut(recording, m.at - ROUND.ticks, ROUND.ticks, recorded, m.round, m.upgrades));
      this.marks = [];
    }
    const { upgrades } = this.player;
    const room = this.mode.isBoss(this.round) ? this.tracks.length - FRIEND.bossKeeps : FRIEND.most;
    const friends = this.tracks.filter((t) => this.turned.includes(t.round)).slice(0, Math.max(0, room));
    const tracks = this.tracks.filter((t) => !friends.includes(t));
    this.turned = [];
    if (this.mode.isBoss(this.round)) {
      const longest = TITAN.roundTicks + bossTicksOn(this.difficulty, this.tracks.length) + BOSS.shadow.extraTicks;
      this.recording = createTrack(this.round, longest, upgrades, this.model.id, this.weapon);
      this.formBoss(tracks);
    } else {
      this.recording = createTrack(this.round, ROUND.ticks, upgrades, this.model.id, this.weapon);
      this.boss = null;
      this.ghosts = this.pastSelves(tracks).map((t) => this.createGhost('ghost', t, GHOST.radius, GHOST.hp));
    }
    for (const t of friends) {
      const g = this.createGhost('ghost', t, GHOST.radius, GHOST.hp);
      this.ghosts.push(Object.assign(g, { friend: true, ally: 1 }));
    }
    this.surprises = this.hasSurprises ? new Surprises(this, new Rng(streamSeed(this.seed, this.round, STREAM.surprises))) : null;
    this.drops.begin(new Rng(streamSeed(this.seed, this.round, STREAM.drops)));
    for (const t of this.rules) t.begin();

    const { player: p } = this;
    // Without a clock you stay where you are, unless a boss or part of a new arena is about to appear there.
    const stays = !this.mode.timed && this.round > 1 && !this.avoids(p.x, p.y)
      && this.ghosts.every((g) => dist2(p.x, p.y, g.x, g.y) >= CROWD.minDist * CROWD.minDist);
    const [x, y] = stays ? [p.x, p.y] : this.safestSpawn();
    Object.assign(this.player, newShip(this.fit(this.ownBuild)), {
      x, y, fireCooldown: 0, dashTicks: 0, dashCooldown: 0, invuln: PLAYER.startInvulnTicks,
      pushX: 0, pushY: 0, sway: 0, shots: 0, heat: 0, wind: 0, windAim: 0, stormIn: COMBO.storm.every, haste: 0,
    });
    this.mirrorTwin();

    this.crowd = twists.length > 0 ? this.twistedCrowd(twists, this.round) : this.crowdOf(this.round);
    beginCrowd(this);
    if (!this.boss) for (let i = 0; i < this.coresOut; i++) this.spawnCore();
  }

  /** The recordings that fly this round. In Classic that is all of them. */
  private pastSelves(tracks: Track[]): Track[] {
    if (!this.bringsGhosts(this.round)) return [];
    return this.mode.id === 'classic' ? tracks : tracks.slice(-TWIST_GHOSTS);
  }

  private twistedCrowd(twists: TwistPick, round: number): Crowd | null {
    if (this.bringsGhosts(round)) return null;
    const crowd = this.fewer(twistCrowd(round, twists));
    if (!this.mode.isBoss(round)) return crowd;
    // The boss is company enough, but nobody can be hunted without a Hunter.
    return crowd.kinds.hunter ? { ...crowd, kinds: { hunter: 1 }, size: 1 } : null;
  }

  /** A build as this round's twists allow it. */
  private fit(build: Build): Build {
    if (this.rules.length === 0) return build;
    let fitted = this.fitted.get(build);
    if (!fitted) {
      fitted = this.rules.reduce((b, t) => t.adjust(b), build);
      this.fitted.set(build, fitted);
    }
    return fitted;
  }

  createGhost(role: Ghost['role'], track: Track | null, radius: number, hp: number): Ghost {
    return {
      ...newShip(buildOf(track?.upgrades ?? [], track?.ship, track?.weapon)),
      role,
      round: track?.round ?? 0,
      track,
      radius,
      maxHp: hp,
      shielded: false,
      flying: false,
      x: track?.x[0] ?? 0,
      y: track?.y[0] ?? 0,
      aim: track?.aim[0] ?? 0,
      dashing: false,
      hp,
      alive: true,
      bladeReady: 0,
      ally: 0,
      friend: false,
      beamReady: 0,
      offX: 0,
      offY: 0,
      pushX: 0,
      pushY: 0,
      vx: 0,
      vy: 0,
      npc: null,
      gap: null,
    };
  }

  private formBoss(tracks: Track[]): void {
    const kind = this.titanOf(this.round);
    if (kind) {
      this.formTitan(kind);
      return;
    }
    const late = 1 + Math.max(0, this.round - ROUND.final) * BOSS.lateHp;
    const heart = this.createGhost('heart', null, BOSS.heartRadius, Math.round(BOSS.heartHp(this.round) * late));
    heart.x = ARENA.w / 2;
    heart.y = ARENA.h / 2;
    heart.shielded = true;
    const selves = tracks.map((t) =>
      this.createGhost('self', t, GHOST.radius, Math.round(BOSS.selfHp(this.round) * late)),
    );
    this.ghosts = [...selves, heart];
    this.boss = this.freshBoss(heart, selves);
    this.placeSelves(this.boss);
  }

  private formTitan(kind: TitanId): void {
    this.ghosts = [];
    const titan = createTitan(kind, this);
    const late = 1 + Math.max(0, this.round - ROUND.final) * BOSS.lateHp;
    const strength = this.mode.id === 'rush' ? RUSH.hp(this.round) : TITAN.hp(this.round);
    titan.begin(Math.round(strength * TITANS[kind].hp * late));
    this.boss = { ...this.freshBoss(this.ghosts[0]!, []), titan };
  }

  private freshBoss(heart: Ghost, selves: Ghost[]): Boss {
    return {
      titan: null, heart, selves, shadow: null,
      move: BOSS.shieldedMoves[0], moveCount: 0, moveStart: 0,
      orbit: 0, chargeAim: 0, stunnedAt: -1, spots: [],
      active: null, turnEnds: 0, lastShot: 0, lastTurn: -1, exposedAt: -1,
      shadowTime: 0, shadowSeen: -1, extraTicks: 0, defeated: false, outro: BOSS.outroTicks,
    };
  }

  private orbitAim(boss: Boss, i: number): number {
    const slot = Math.floor((i * AIM_STEPS) / boss.selves.length);
    return (Math.floor(boss.orbit) + slot) & (AIM_STEPS - 1);
  }

  private placeSelves(boss: Boss): void {
    boss.selves.forEach((g, i) => {
      const a = this.orbitAim(boss, i);
      g.x = boss.heart.x + cosAim(a) * BOSS.orbit;
      g.y = boss.heart.y + sinAim(a) * BOSS.orbit;
      g.dashing = false;
      g.flying = false;
      if (g !== boss.active) g.aim = a;
    });
  }

  protected endRound(): void {
    if (!this.mode.timed) {
      if (!this.boss) this.marks.push({ at: this.tick, round: this.round, upgrades: [...this.player.upgrades] });
    } else if (!this.boss) {
      flyBack(this.recording, this.tick);
      this.tracks.push(this.recording);
      if (this.tracks.length > Math.min(this.mode.keeps, this.difficulty.maxGhosts)) this.tracks.shift();
    }
    const reached = this.progress >= this.quota;
    const met = this.boss ? this.boss.defeated : reached !== this.laws.reversed;
    this.met = met;
    if (!met) {
      this.player.hearts--;
      this.lastHurt = this.laws.reversed ? { how: 'rival', owner: this.laws.rival } : { how: 'time', owner: 0 };
      this.events.push({ type: 'quotaMissed' });
    }
    if (this.player.hearts <= 0) {
      this.status = 'dead';
      return;
    }
    if (this.boss && met) {
      const heals = this.mode.id === 'rush' ? RUSH.heals : 1;
      this.player.hearts = Math.min(this.maxHearts, this.player.hearts + heals);
    }
    if (this.round === this.mode.final) {
      // Nothing left to risk it for, so whoever gets here keeps the score.
      this.won = met;
      this.status = 'banked';
      return;
    }
    this.status = 'roundOver';
    if (!met) return;
    // In Endless the next boss is made of the next rounds, so there is nobody to erase.
    if (this.boss) this.mustErase = this.mode.timed && this.tracks.length > 0;
    this.offers = this.drawOffers();
  }

  /**
   * Shuffles every upgrade first and drops what you cannot take after. Two players on
   * the same seed are then offered the same things, as far as their own picks allow.
   * Once you own something, there is always a level to gain and something new.
   * instead: the ones you had enough of. They only come back if there is nothing else.
   */
  private drawOffers(instead: readonly UpgradeId[] = []): UpgradeId[] {
    const p = this.player;
    const rng = new Rng(streamSeed(this.seed, this.round, instead.length ? STREAM.reroll : STREAM.offers));
    const { useless } = this;
    const kinds = this.special?.kinds;
    const pool = UPGRADES.filter((u) => !useless.includes(u.id) && (!kinds || kinds.includes(u.kind))).map((u) => u.id);
    const shuffled: UpgradeId[] = [];
    while (pool.length > 0) shuffled.push(...pool.splice(Math.floor(rng.next() * pool.length), 1));
    const owned = (id: UpgradeId) => p.upgrades.includes(id);
    const count = this.booster === 'wide' && p.upgrades.length === 0 ? WIDE_OFFERS : UPGRADE.offers;
    const ranked = [...shuffled.filter((id) => !instead.includes(id)), ...shuffled.filter((id) => instead.includes(id))];
    const legal = ranked.filter((id) =>
      levelOf(p.upgrades, id) < MAX_LEVEL
      && (id !== 'glass' || owned(id) || p.hearts > UPGRADE.glass.heartCost));
    const offers = legal.slice(0, count);
    for (const wanted of [owned, (id: UpgradeId) => !owned(id)]) {
      const found = legal.find((id) => wanted(id) && !instead.includes(id));
      if (found && !offers.some(wanted)) offers[offers.length - 1] = found;
    }
    return offers;
  }

  /** The spawn point whose nearest ghost is farthest away. */
  safestSpawn(from: { x: number; y: number }[] = []): [number, number] {
    let best: [number, number] = [ARENA.w / 2, ARENA.h / 2];
    let bestDist = -1;
    for (const [fx, fy] of SPAWNS) {
      const x = fx * ARENA.w;
      const y = fy * ARENA.h;
      let nearest = ARENA.w * ARENA.w * 4;
      for (const g of [...this.ghosts, ...from]) nearest = Math.min(nearest, dist2(x, y, g.x, g.y));
      if (this.avoids(x, y)) nearest = 0;
      if (nearest > bestDist) {
        bestDist = nearest;
        best = [x, y];
      }
    }
    return best;
  }

  /** One takes the place of another: at once, or in the first rounds after a while. */
  private nextCore(): void {
    if (this.opens) this.coresDue.push(OPENING.wait);
    else this.spawnCore();
  }

  private stepCores(): void {
    if (this.coresDue.length === 0) return;
    const due = this.coresDue.map((left) => left - this.rate);
    this.coresDue = due.filter((left) => left > 0);
    for (let i = this.coresDue.length; i < due.length; i++) this.spawnCore();
  }

  spawnCore(): void {
    const m = CORE.wallMargin;
    const { x0, y0, x1, y1 } = this.field;
    let x = 0;
    let y = 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      let spot: [number, number] | null = null;
      for (const t of this.rules) spot ??= t.coreSpot();
      [x, y] = spot ?? [this.rng.range(x0 + m, x1 - m), this.rng.range(y0 + m, y1 - m)];
      const farFromPlayer =
        dist2(x, y, this.player.x, this.player.y) >= CORE.minPlayerDist * CORE.minPlayerDist;
      const farFromCores = this.cores.every(
        (c) => dist2(x, y, c.x, c.y) >= CORE.minCoreDist * CORE.minCoreDist,
      );
      if (farFromPlayer && farFromCores && this.rules.every((t) => t.coreFits(x, y))) break;
    }
    const core: Core = { x, y, hp: CORE.hp, bornTick: this.tick, bladeReady: 0 };
    this.cores.push(core);
    for (const t of this.rules) t.dress(core);
  }

  private removeCore(c: Core, type: 'coreLost' | 'coreTaken'): void {
    if (!this.cores.includes(c)) return;
    this.cores = this.cores.filter((o) => o !== c);
    this.events.push({ type, x: c.x, y: c.y });
    if (!this.boss && !c.extra) this.nextCore();
  }

  /** Destroyed, and nobody gets it. */
  loseCore(c: Core): void {
    this.removeCore(c, 'coreLost');
  }

  private stepPlayer(pressed: number): void {
    const cmd = this.rules.reduce((c, t) => t.control(c), pressed);
    const p = this.player;
    p.build = this.fit(this.ownBuild);
    const { build } = p;
    const frozen = this.ownRate === 0;
    this.recover(p, 0, this.ownRate);
    p.aim = (commandAim(cmd) + Math.round(p.sway)) & (AIM_STEPS - 1);
    // Your hands are full while you hold on to a bullet.
    const firing = (cmd & BTN.fire) !== 0 && !this.hands.holding;
    const winds = build.weapon === 'beam';
    const letsGo = winds && !firing && p.wind > 0;
    // A thumb that lets go no longer aims.
    if (letsGo) p.aim = p.windAim;
    p.sway *= UPGRADE.heavy.swayKept;
    if (!frozen) {
      // Can end up between -1 and 0: the next shot is then due that much sooner.
      p.fireCooldown = p.fireCooldown > 0 ? p.fireCooldown - 1 : 0;
      if (p.stormIn > 0) p.stormIn--;
      if (p.haste > 0) p.haste--;
      if (p.dashCooldown > 0) p.dashCooldown--;
      if (p.invuln > 0) p.invuln--;
    }

    let mx = (cmd & BTN.right ? 1 : 0) - (cmd & BTN.left ? 1 : 0);
    let my = (cmd & BTN.down ? 1 : 0) - (cmd & BTN.up ? 1 : 0);
    if (mx !== 0 && my !== 0) {
      mx *= DIAGONAL;
      my *= DIAGONAL;
    }

    const dashStarts = (cmd & BTN.dash) !== 0 && p.dashCooldown === 0;
    if (dashStarts) {
      const still = mx === 0 && my === 0;
      p.dashX = still ? cosAim(p.aim) : mx;
      p.dashY = still ? sinAim(p.aim) : my;
      p.dashTicks = PLAYER.dashTicks;
      p.dashCooldown = PLAYER.dashCooldown;
      this.events.push({ type: 'dash', x: p.x, y: p.y });
    }

    const dashing = p.dashTicks > 0;
    this.dashed = dashing;
    if (dashing) {
      p.dashTicks--;
      p.x += p.dashX * PLAYER.dashSpeed;
      p.y += p.dashY * PLAYER.dashSpeed;
      p.invuln = Math.max(p.invuln, 1);
    } else {
      const speed = PLAYER.speed * this.model.speed * (this.drops.has('speed') ? DROP.speed.speed : 1)
        * (p.haste > 0 ? UPGRADE.glass.hasteSpeed : 1) * (this.rate < 1 && !this.stopped ? build.slowSpeed : 1);
      p.x += mx * speed + p.pushX;
      p.y += my * speed + p.pushY;
    }
    p.pushX *= 1 - PUSH.slows;
    p.pushY *= 1 - PUSH.slows;
    for (const t of this.rules) t.drag(p);
    // Closing walls check for themselves: running into them has to hurt.
    p.x = clamp(p.x, PLAYER.radius, ARENA.w - PLAYER.radius);
    p.y = clamp(p.y, PLAYER.radius, ARENA.h - PLAYER.radius);
    this.mirrorTwin();

    p.heat = firing ? p.heat + 1 : 0;
    const hot = Math.min(1, p.heat / UPGRADE.rapid.hotTicks);
    const faster = (1 + build.fireBonus + build.hotBonus * hot) * (this.drops.has('speed') ? DROP.speed.fire : 1);
    let shoots = firing && p.fireCooldown <= 0;
    if (winds) {
      if (shoots) {
        p.wind += faster * this.ownRate;
        p.windAim = p.aim;
      }
      shoots = letsGo || p.wind >= WEAPON.beam.full;
    }
    let beam = false;
    let storm = false;
    if (shoots) {
      p.fireCooldown += (winds ? WEAPON.beam.rest : build.cooldown) / faster;
      p.shots++;
      beam = winds || build.combos.has('railgun') && p.shots % COMBO.railgun.every === 0;
      storm = build.combos.has('storm') && p.stormIn === 0;
      if (storm) p.stormIn = COMBO.storm.every;
    }

    const ultimate = (cmd & BTN.ultimate) !== 0 && this.charge >= ULTIMATE.charge && this.ultimateLeft === 0;
    const flags =
      (ultimate ? TRACK_ULTIMATE : 0) |
      (shoots && !beam ? TRACK_FIRED : 0) |
      (beam ? TRACK_BEAM : 0) |
      (storm ? TRACK_STORM : 0) |
      (dashing ? TRACK_DASHING : 0) |
      (dashStarts ? TRACK_DASH_START : 0) |
      (dashing && p.dashTicks === 0 ? TRACK_DASH_END : 0);
    this.act(flags, p, 0);
    if (this.twin) this.act(flags & ~TRACK_ULTIMATE, this.twin, 0);
    if (shoots) p.wind = 0;
    if (shoots && build.kick > 0) {
      p.pushX -= cosAim(p.aim) * build.kick;
      p.pushY -= sinAim(p.aim) * build.kick;
    }
    if (shoots && build.recoils) {
      p.sway += SWAY[p.shots % SWAY.length]! * UPGRADE.heavy.sway;
    }

    if (this.tick >= this.recording.x.length) this.recording = extend(this.recording);
    const t = this.recording;
    t.x[this.tick] = p.x;
    t.y[this.tick] = p.y;
    t.aim[this.tick] = p.aim;
    t.flags[this.tick] = flags;
  }

  private stepGhosts(): void {
    const now = Math.floor(this.ghostTime);
    const part = this.ghostTime - now;
    const last = ROUND.ticks - 1;
    const { backwards } = this.laws;
    const at = backwards ? last - now : now;
    const next = backwards ? Math.max(at - 1, 0) : Math.min(at + 1, last);
    // In bullet time several steps can land on one recorded tick: act on it once.
    const fresh = now !== this.lastTrackTick;
    for (const g of this.ghosts) {
      const t = g.track;
      if (!g.alive || !t) continue;
      const flags = backwards ? rewound(t.flags[at]!) : t.flags[at]!;
      if (this.surprises?.leads(g, t.x[at]!, t.y[at]!, fresh && (flags & (TRACK_FIRED | TRACK_BEAM)) !== 0)) continue;
      this.follow(g, t, at, next, part);
      g.aim = this.lured(g, t.aim[at]!);
      g.dashing = (flags & TRACK_DASHING) !== 0;
      if (fresh) this.act(flags, g, t.round);
    }
    this.lastTrackTick = now;
    this.ghostTime += this.rate;
  }

  /** Puts a ghost where its recording has it. */
  private follow(g: Ghost, t: Track, at: number, next: number, part: number): void {
    this.drift(g);
    const { x, y } = g;
    g.x = clamp(between(t.x, at, next, part, leaps(t, at, next)) + g.offX, g.radius, ARENA.w - g.radius);
    g.y = clamp(between(t.y, at, next, part, leaps(t, at, next)) + g.offY, g.radius, ARENA.h - g.radius);
    g.vx = g.x - x;
    g.vy = g.y - y;
  }

  /** Boss fights last longer than a recording, so friends fly theirs back and forth. */
  private flyFriends(): void {
    const now = Math.floor(this.ghostTime);
    const last = ROUND.ticks - 1;
    const spot = (time: number) => {
      const at = time % (2 * last);
      return at <= last ? at : 2 * last - at;
    };
    for (const g of this.ghosts) {
      if (g.friend && g.alive && g.track) this.follow(g, g.track, spot(now), spot(now + 1), this.ghostTime - now);
    }
  }

  /** Moves a pushed ghost off its path, then lets it find its way back. */
  private drift(g: Ghost): void {
    const { slows, returns, max } = PUSH;
    g.offX = clamp((g.offX + g.pushX * this.rate) * (1 - returns * this.rate), -max, max);
    g.offY = clamp((g.offY + g.pushY * this.rate) * (1 - returns * this.rate), -max, max);
    g.pushX *= 1 - slows * this.rate;
    g.pushY *= 1 - slows * this.rate;
  }

  /** Bosses are too heavy to push. */
  private push(o: Ghost | Player, aim: number, speed: number): void {
    if ('role' in o && ((this.boss && o.role !== 'npc') || o.shielded)) return;
    o.pushX += cosAim(aim) * speed;
    o.pushY += sinAim(aim) * speed;
  }

  /** Counts down whatever a ship is waiting for. */
  private recover(ship: Ship, round: number, rate: number): void {
    ship.rage = Math.max(0, ship.rage - rate);
    ship.bladesOut = Math.max(0, ship.bladesOut - rate);
    if (ship.guardIn <= 0) return;
    ship.guardIn = Math.max(0, ship.guardIn - rate);
    if (ship.guardIn > 0) return;
    ship.guard = true;
    this.events.push({ type: 'shieldBack', x: ship.x, y: ship.y, round });
  }

  private breakShield(ship: Ship, round: number): void {
    const { build } = ship;
    ship.guard = false;
    this.events.push({ type: 'shieldBroken', x: ship.x, y: ship.y, round });
    if (ship.recharges > 0) {
      ship.recharges--;
      ship.guardIn = UPGRADE.shield.rechargeTicks;
    }
    if (build.combos.has('lastStand')) ship.rage = COMBO.lastStand.ticks;
    if (!build.shieldPushes) return;
    const { push, pushYou, pushRadius } = UPGRADE.shield;
    const targets = round === 0 ? this.ghosts.filter((g) => g.alive) : [this.player];
    for (const o of targets) {
      if (dist2(ship.x, ship.y, o.x, o.y) > pushRadius * pushRadius) continue;
      this.push(o, aimAlong(o.x - ship.x, o.y - ship.y), round === 0 ? push : pushYou);
    }
  }

  /** True while a charge has left the boss open to extra damage. */
  get bossStunned(): boolean {
    return this.boss !== null && this.boss.stunnedAt >= 0;
  }

  private stepBoss(boss: Boss): void {
    const now = Math.floor(this.ghostTime);
    // In bullet time several steps can land on one tick of its time: act on it once.
    const fresh = now !== this.lastTrackTick;
    this.lastTrackTick = now;
    if (boss.defeated) return;
    if (boss.titan) {
      boss.titan.step();
      this.ghostTime += this.rate;
      return;
    }
    if (boss.shadow) this.stepShadow(boss, boss.shadow, now);
    else {
      const since = now - boss.moveStart;
      let done = false;
      switch (boss.move) {
        case 'turns': done = this.moveTurns(boss, now, since, fresh); break;
        case 'rings': done = this.moveRings(boss, since, fresh); break;
        case 'crossfire': done = this.moveCrossfire(boss, since, fresh); break;
        case 'charge': done = this.moveCharge(boss, now, since); break;
        case 'scatter': done = this.moveScatter(boss, since, fresh); break;
      }
      if (done) this.startMove(boss, now + 1, boss.moveCount + 1);
    }
    this.ghostTime += this.rate;
  }

  private startMove(boss: Boss, at: number, count: number): void {
    const moves = boss.exposedAt >= 0 ? BOSS.exposedMoves : BOSS.shieldedMoves;
    boss.move = moves[count % moves.length]!;
    boss.moveCount = count;
    boss.moveStart = at;
    boss.stunnedAt = -1;
    boss.active = null;
    boss.turnEnds = at;
    if (boss.move === 'scatter') boss.spots = this.scatterSpots(boss);
    if (boss.move === 'charge') boss.chargeAim = this.aimAtPlayer(boss.heart);
    this.events.push({ type: 'bossMove', move: boss.move, x: boss.heart.x, y: boss.heart.y });
  }

  private aimAtPlayer(from: { x: number; y: number }): number {
    const you = this.nearestBody(from.x, from.y);
    return aimAlong(you.x - from.x, you.y - from.y);
  }

  private glide(g: Ghost, goalX: number, goalY: number, perTick: number): void {
    const m = BOSS.wallMargin;
    const { x0, y0, x1, y1 } = this.field;
    const x = clamp(goalX, x0 + m, x1 - m);
    const y = clamp(goalY, y0 + m, y1 - m);
    const speed = perTick * this.rate;
    if (dist2(g.x, g.y, x, y) <= speed * speed * 4) return;
    const a = aimAlong(x - g.x, y - g.y);
    g.x += cosAim(a) * speed;
    g.y += sinAim(a) * speed;
  }

  /**
   * Your past selves take turns shooting. They keep the rhythm, dashes and upgrades
   * from their recordings, but they aim at you.
   */
  private moveTurns(boss: Boss, now: number, since: number, fresh: boolean): boolean {
    if (!boss.active?.alive || boss.active.ally > 0 || now >= boss.turnEnds) {
      boss.active = null;
      // Carries on from whoever went last, so everyone gets a turn across moves.
      for (let i = 1; i <= boss.selves.length; i++) {
        const next = boss.selves[(boss.lastTurn + i) % boss.selves.length]!;
        if (!next.alive || next.ally > 0) continue;
        boss.active = next;
        boss.lastTurn = (boss.lastTurn + i) % boss.selves.length;
        break;
      }
      boss.turnEnds = now + BOSS.turnTicks;
    }
    const g = boss.active;
    const track = g?.track;
    if (!g || !track) return true;

    const at = now % ROUND.ticks;
    this.glide(boss.heart, track.x[at]!, track.y[at]!, BOSS.speed);
    boss.orbit += BOSS.orbitStep * this.rate;
    this.placeSelves(boss);
    g.aim = turnAim(g.aim, this.aimAtPlayer(g), Math.floor(BOSS.aimStep * this.rate));
    if (fresh && now >= BOSS.graceTicks) this.actAimed(boss, g, track.flags[at]!, now);
    return since >= BOSS.turnsTicks;
  }

  /** Acts out recorded flags, with the shots thinned to something you can dodge. */
  private actAimed(boss: Boss, g: Ghost, flags: number, now: number): void {
    const gap = now - boss.lastShot;
    const fires = (flags & TRACK_FIRED && gap >= BOSS.minShotGap) || gap >= BOSS.maxShotGap;
    if (fires) boss.lastShot = now;
    const what = (flags & ~TRACK_FIRED) | (fires ? TRACK_FIRED : 0);
    this.act(what, g, g.round);
  }

  /** The bare heart hunts you, throwing rings and single aimed shots. */
  private moveRings(boss: Boss, since: number, fresh: boolean): boolean {
    const { heart } = boss;
    const goal = this.nearestBody(heart.x, heart.y);
    this.glide(heart, goal.x, goal.y, BOSS.exposedSpeed);
    if (fresh && since > 0) {
      if (since % BOSS.ring.every === 0) {
        const count = BOSS.ring.bullets(this.round);
        // Every other ring is turned half a gap, so standing still never works twice.
        const half = (since / BOSS.ring.every) % 2;
        for (let i = 0; i < count; i++) {
          const a = Math.floor(((i + half / 2) * AIM_STEPS) / count);
          this.addBullet(heart.x, heart.y, a, {
            hostile: true, owner: heart.round, range: BOSS.ring.range,
          });
        }
        this.events.push({ type: 'shot', x: heart.x, y: heart.y, aim: 0, hostile: true });
      } else if (since % BOSS.exposedShotEvery === 0) {
        heart.aim = this.aimAtPlayer(heart);
        this.shoot(heart, heart.round);
      }
    }
    return since >= BOSS.ringsTicks;
  }

  /** Stands still and sprays spinning arms of bullets. The spin reverses halfway. */
  private moveCrossfire(boss: Boss, since: number, fresh: boolean): boolean {
    const { warn, fire, gap, orbitStep, arms, range } = BOSS.crossfire;
    const direction = since < warn + fire / 2 ? 1 : -1;
    boss.orbit += orbitStep * direction * this.rate;
    this.placeSelves(boss);
    if (fresh && since >= warn && (since - warn) % gap === 0) {
      const alive = boss.selves.filter((g) => g.alive && g.ally === 0);
      const sources = alive.length > 0 ? alive : [boss.heart];
      // Fewer sources fire more ways each, so the pattern never collapses to one arm.
      const ways = Math.ceil(arms / sources.length);
      for (const g of sources) {
        const base = g === boss.heart ? Math.floor(boss.orbit) : g.aim;
        for (let i = 0; i < ways; i++) {
          const a = (base + Math.floor((i * AIM_STEPS) / ways)) & (AIM_STEPS - 1);
          this.addBullet(g.x, g.y, a, { hostile: true, owner: g.round, range });
        }
      }
      this.events.push({
        type: 'shot', x: boss.heart.x, y: boss.heart.y, aim: 0, hostile: true,
      });
    }
    return since >= warn + fire;
  }

  /** Follows you with its aim, locks the line, rams until it hits a wall, then is stunned. */
  private moveCharge(boss: Boss, now: number, since: number): boolean {
    const { warn, lock, speed, wallMargin: m, stun } = BOSS.charge;
    const { heart } = boss;
    if (boss.stunnedAt >= 0) return now - boss.stunnedAt >= stun;
    if (since < warn) {
      if (since < warn - lock) boss.chargeAim = this.aimAtPlayer(heart);
      boss.orbit += BOSS.orbitStep * this.rate;
      this.placeSelves(boss);
      return false;
    }
    if (since === warn && this.rate > 0) this.events.push({ type: 'bossRam', x: heart.x, y: heart.y });
    const x = heart.x + cosAim(boss.chargeAim) * speed * this.rate;
    const y = heart.y + sinAim(boss.chargeAim) * speed * this.rate;
    const { x0, y0, x1, y1 } = this.field;
    heart.x = clamp(x, x0 + m, x1 - m);
    heart.y = clamp(y, y0 + m, y1 - m);
    this.placeSelves(boss);
    if (heart.x !== x || heart.y !== y) {
      boss.stunnedAt = now;
      this.events.push({ type: 'bossStunned', x: heart.x, y: heart.y });
    }
    return false;
  }

  /** Where each self goes: a place it has been in its round, away from you and from the others. */
  private scatterSpots(boss: Boss): Spot[] {
    const { fromYou, apart, tries, wallMargin: m } = BOSS.scatter;
    const { x0, y0, x1, y1 } = this.field;
    const spots: Spot[] = [];
    for (const g of boss.selves) {
      let best = { x: g.x, y: g.y };
      let most = -1;
      for (let i = 0; i < tries && most < 1; i++) {
        const at = Math.floor(this.rng.next() * ROUND.ticks);
        const spot = { x: clamp(g.track?.x[at] ?? g.x, x0 + m, x1 - m), y: clamp(g.track?.y[at] ?? g.y, y0 + m, y1 - m) };
        // Squared, as only the order matters: 1 or more is far enough from everything.
        const room = Math.min(
          dist2(spot.x, spot.y, this.player.x, this.player.y) / (fromYou * fromYou),
          ...spots.map((s) => dist2(spot.x, spot.y, s.x, s.y) / (apart * apart)),
        );
        if (room > most) [best, most] = [spot, room];
      }
      spots.push(best);
    }
    return spots;
  }

  /** The formation breaks: every self goes to its spot, stays around it, and they shoot in turn. */
  private moveScatter(boss: Boss, since: number, fresh: boolean): boolean {
    const { travel, hold, wait, shotGap, sway } = BOSS.scatter;
    const time = since + this.ghostTime - Math.floor(this.ghostTime);
    const there = since >= travel && since < travel + hold;
    boss.selves.forEach((g, i) => {
      if (!g.alive) return;
      const spot = boss.spots[i]!;
      g.flying = !there;
      g.dashing = false;
      if (there) {
        // Once around a small figure of eight, which ends where it began.
        const turn = Math.floor(((time - travel) / hold) * AIM_STEPS);
        g.x = spot.x + sinAim(turn & (AIM_STEPS - 1)) * sway;
        g.y = spot.y + sinAim((turn * 2) & (AIM_STEPS - 1)) * sway * 0.6;
        g.aim = turnAim(g.aim, this.aimAtPlayer(g), Math.floor(BOSS.aimStep * this.rate));
        return;
      }
      // Out: 0 to 1. Back: 1 to 0. It slows down before it arrives.
      const part = clamp(since < travel ? time / travel : 1 - (time - travel - hold) / travel, 0, 1);
      const away = part * (2 - part);
      const a = this.orbitAim(boss, i);
      const homeX = boss.heart.x + cosAim(a) * BOSS.orbit;
      const homeY = boss.heart.y + sinAim(a) * BOSS.orbit;
      g.x = homeX + (spot.x - homeX) * away;
      g.y = homeY + (spot.y - homeY) * away;
    });
    const into = since - travel - wait;
    if (fresh && there && into >= 0 && into % shotGap === 0) {
      const ready = boss.selves.filter((g) => g.alive && g.ally === 0);
      const g = ready[(into / shotGap) % ready.length];
      if (g) this.act(TRACK_FIRED, g, g.round);
    }
    return since >= travel * 2 + hold - 1;
  }

  /** The broken heart becomes you: it retraces this fight a few seconds behind you. */
  private raiseShadow(boss: Boss): void {
    const { heart } = boss;
    const shadow = this.createGhost('shadow', null, PLAYER.radius, BOSS.shadow.hp(this.round));
    Object.assign(shadow, newShip(this.player.build));
    shadow.round = -1;
    shadow.shielded = true;
    shadow.flying = true;
    shadow.x = heart.x;
    shadow.y = heart.y;
    boss.shadow = shadow;
    boss.shadowTime = Math.max(0, this.tick + 1 - BOSS.shadow.delay); // first used next tick
    boss.moveStart = Math.floor(this.ghostTime);
    boss.stunnedAt = -1;
    boss.extraTicks = BOSS.shadow.extraTicks;
    this.ghosts.push(shadow);
    this.events.push({ type: 'shadowRises', x: heart.x, y: heart.y });
  }

  private stepShadow(boss: Boss, g: Ghost, now: number): void {
    const t = this.recording;
    const at = Math.floor(boss.shadowTime);
    const part = boss.shadowTime - at;
    const x = between(t.x, at, at + 1, part, leaps(t, at, at + 1));
    const y = between(t.y, at, at + 1, part, leaps(t, at, at + 1));
    const flags = t.flags[at]!;
    const rising = now - boss.moveStart;
    if (rising < BOSS.shadow.rise) {
      // Flies from the broken heart to your old path before it can hurt you.
      const k = rising / BOSS.shadow.rise;
      g.x = boss.heart.x + (x - boss.heart.x) * k;
      g.y = boss.heart.y + (y - boss.heart.y) * k;
      g.aim = this.aimAtPlayer(g);
    } else {
      g.shielded = false;
      g.flying = false;
      g.x = x;
      g.y = y;
      g.dashing = (flags & TRACK_DASHING) !== 0;
      g.aim = turnAim(g.aim, this.aimAtPlayer(g), Math.floor(BOSS.aimStep * this.rate));
      if (boss.shadowSeen !== at) this.actAimed(boss, g, flags, now);
    }
    boss.shadowSeen = at;
    boss.shadowTime += this.rate;
  }

  /** What a ship does on a tick. You and your ghosts share this, so they cannot drift apart. */
  act(flags: number, ship: Ship, owner: number): void {
    if (owner !== 0 && (ship as Ghost).ally > 0) return; // it has other things to do
    const { x, y, build } = ship;
    const { combos } = build;
    const hostile = owner !== 0;
    if (flags & TRACK_FIRED) this.shoot(ship, owner);
    if (flags & TRACK_BEAM) this.aimBeam(ship, owner);
    // Yours was thrown by your hands already.
    if (flags & TRACK_THROW && hostile) {
      const { radius, range, pace } = GRAB.hostile;
      this.addBullet(x, y, ship.aim, { hostile, owner, radius, range, pace });
    }
    if (flags & TRACK_STORM) {
      const { bullets, ghostBullets, ghostFuse } = COMBO.storm;
      this.addBomb('storm', x, y, owner, {
        count: hostile ? ghostBullets : bullets, fuse: hostile ? ghostFuse : 0,
      });
    }
    if (flags & TRACK_DASH_START) {
      ship.chained = combos.has('chain') ? this.setOffMines(owner) : 0;
      if (build.minesPerDash > 0) this.dropMine(ship, owner);
      if (combos.has('buzzsaw')) {
        const { perBlade, least, ghostFuse, backAfter } = COMBO.buzzsaw;
        ship.bladesOut = backAfter;
        this.addBomb('saws', x, y, owner, {
          count: Math.max(least, build.blades * perBlade), fuse: hostile ? ghostFuse : 0,
        });
      }
    }
    if (flags & TRACK_DASH_END) {
      if (build.minesPerDash > 1) this.dropMine(ship, owner);
      if (build.blastRadius > 0) {
        this.addBomb('blast', x, y, owner, {
          radius: build.blastRadius * (1 + COMBO.chain.growth * ship.chained),
          damage: UPGRADE.blast.damage,
          fuse: hostile ? UPGRADE.blast.ghostFuse : 0,
        });
      }
    }
    if (flags & TRACK_ULTIMATE) {
      if (!hostile) startUltimate(this);
      else {
        this.addBomb('ultimate', x, y, owner, { radius: ULTIMATE.ghostRadius, fuse: ULTIMATE.ghostFuse });
      }
    }
  }

  addBomb(kind: Bomb['kind'], x: number, y: number, owner: number, o: Partial<Bomb>): void {
    this.bombs.push({
      kind, x, y, owner, radius: 0, damage: 0, count: 0, homes: false, pulls: false, age: 0, fuse: null,
      fuseFrom: o.fuse ?? 0, lasting: false, ...o,
    });
  }

  private dropMine(ship: Ship, owner: number, homes = false): void {
    const { x, y, build } = ship;
    this.addBomb('mine', x, y, owner, {
      radius: build.mineRadius, damage: UPGRADE.mines.damage, pulls: build.minesPull, homes,
    });
    this.events.push({ type: 'mineDropped', x, y });
  }

  /** Lights every waiting mine of one owner, oldest first. Returns how many that were. */
  private setOffMines(owner: number): number {
    const { gap, growth, most } = COMBO.chain;
    const first = owner === 0 ? 0 : UPGRADE.mines.ghostFuse;
    let n = 0;
    for (const b of this.bombs) {
      if (b.kind !== 'mine' || b.owner !== owner || b.fuse !== null) continue;
      b.radius *= 1 + growth * Math.min(n, most);
      b.fuse = b.fuseFrom = first + n * gap;
      n++;
    }
    return Math.min(n, most);
  }

  damageAround(x: number, y: number, radius: number, damage: number): void {
    for (const g of this.ghosts) {
      if (this.canHurt(g) && touching(x, y, radius, g.x, g.y, g.radius)) this.damageGhost(g, damage);
    }
    for (const c of [...this.cores]) {
      if (touching(x, y, radius, c.x, c.y, CORE.radius)) this.damageCore(c, damage);
    }
  }

  /** Ghosts keep the dash invincibility they had when you were flying them. */
  canHurt(g: Ghost): boolean {
    return g.alive && !g.dashing && !g.shielded && g.ally === 0;
  }

  addBullet(
    x: number, y: number, aim: number,
    o: {
      hostile: boolean; owner: number; range?: number; damage?: number; radius?: number;
      build?: Build; blade?: boolean; pace?: number; twin?: boolean; from?: Ship; thrown?: boolean;
    },
  ): void {
    const pace = o.pace ?? 1;
    const speed = this.bulletSpeed(o.hostile) * pace;
    const { bounces } = this.laws;
    const build = o.build ?? PLAIN;
    const from = o.from ?? null;
    const flies = build.combos.has('boomerang');
    const returns = flies || from !== null;
    const dx = cosAim(aim);
    const dy = sinAim(aim);
    this.bullets.push({
      x: x + dx * BULLET.muzzle,
      y: y + dy * BULLET.muzzle,
      vx: dx * speed,
      vy: dy * speed,
      aim,
      ticksLeft: Math.round(((o.range ?? build.range) * (bounces > 0 ? TWIST.bounce.range : 1)) / speed),
      hostile: o.hostile,
      owner: o.owner,
      damage: o.damage ?? BULLET.damage,
      radius: o.radius ?? BULLET.radius + (o.hostile ? 0 : BULLET.wider),
      build,
      bounces: bounces || build.bounces,
      flown: 0,
      split: false,
      returns,
      homeX: x,
      homeY: y,
      blade: o.blade ?? false,
      pace,
      wild: false,
      twin: o.twin ?? false,
      warped: false,
      pierced: build.pierces || returns || o.blade ? [] : null,
      nearMiss: 'none',
      from,
      back: false,
      again: flies && from !== null,
      thrown: o.thrown ?? false,
    });
  }

  bulletSpeed(hostile: boolean): number {
    return BULLET.speed * (hostile ? this.difficulty.bulletSpeedScale * this.laws.hostilePace : 1);
  }

  /** Aim steps between the bullets of a shot. A ghost with fewer of them covers the same angle. */
  spreadOf(build: Build, hostile: boolean): number {
    const { fan, hostileFan, spread } = build;
    return hostile && hostileFan > 1 ? (spread * (fan - 1)) / (hostileFan - 1) : spread;
  }

  /** Every direction a ship fires in at once, off its aim, and each one's share of the damage. */
  private barrels(build: Build, hostile: boolean): [offset: number, share: number][] {
    const fan = hostile ? build.hostileFan : build.fan;
    const spread = this.spreadOf(build, hostile);
    const all = Array.from({ length: fan }, (_, i): [number, number] => [Math.round((i - (fan - 1) / 2) * spread), 1]);
    if (build.rearScale > 0) all.push([AIM_STEPS / 2, build.rearScale]);
    if (build.sideScale > 0) all.push([AIM_STEPS / 4, build.sideScale], [-AIM_STEPS / 4, build.sideScale]);
    return all;
  }

  shoot(ship: Ship, owner: number): void {
    const { x, y, aim, build } = ship;
    if (build.weapon === 'beam') {
      this.aimBeam(ship, owner);
      return;
    }
    const hostile = owner !== 0;
    const raging = ship.rage > 0;
    const damage = build.damage * (raging ? COMBO.lastStand.damageScale : 1);
    const radius = hostile
      ? build.hostileRadius * (raging ? COMBO.lastStand.hostileRadiusScale : 1)
      : build.bulletRadius;
    const blade = build.weapon === 'blade';
    for (const [offset, share] of this.barrels(build, hostile)) {
      this.addBullet(x, y, (aim + offset) & (AIM_STEPS - 1), {
        hostile, owner, damage: damage * share, radius, build, twin: ship === this.twin, pace: build.pace,
        ...(blade && { blade, from: ship }),
      });
    }
    this.events.push({
      type: 'shot',
      x: x + cosAim(aim) * BULLET.muzzle,
      y: y + sinAim(aim) * BULLET.muzzle,
      aim,
      hostile,
      weapon: build.weapon,
    });
  }

  /** Yours fires at once. A ghost's shows its line first, and needs a rest in between. */
  private aimBeam(ship: Ship, owner: number): void {
    const { x, y, aim, build } = ship;
    const { railgun, lastStand } = COMBO;
    const charged = build.weapon === 'beam';
    const barrels: [number, number][] = charged ? this.barrels(build, owner !== 0) : [[0, 1]];
    const beam = (offset: number) => ({
      x, y, aim: (aim + offset) & (AIM_STEPS - 1), owner, reach: charged ? build.range : ARENA.w * 2,
    });
    if (owner === 0) {
      const { full, least, most } = WEAPON.beam;
      const k = Math.min(1, this.player.wind / full);
      const damage = (charged ? build.damage * (least + most * k * k) : build.damage * build.fan * railgun.damageScale)
        * (this.player.rage > 0 ? lastStand.damageScale : 1);
      for (const [offset, share] of barrels) {
        this.fireBeam({
          ...beam(offset), fuse: 0, radius: charged ? build.bulletRadius : railgun.radius, damage: damage * share,
        }, ship === this.twin);
      }
      return;
    }
    const g = ship as Ghost;
    if (this.ghostTime < g.beamReady) return;
    g.beamReady = this.ghostTime + (charged ? WEAPON.beam.ghostRest : railgun.ghostCooldown);
    for (const [offset] of barrels) {
      this.beams.push({ ...beam(offset), fuse: railgun.ghostFuse, radius: railgun.hostileRadius, damage: 0 });
    }
    this.events.push({ type: 'charging', x, y });
  }

  private fireBeam(b: Beam, twin = false): void {
    const hostile = b.owner !== 0;
    const dx = cosAim(b.aim);
    const dy = sinAim(b.aim);
    const hits = (o: { x: number; y: number }, radius: number) => {
      const along = (o.x - b.x) * dx + (o.y - b.y) * dy;
      const off = Math.abs((o.y - b.y) * dx - (o.x - b.x) * dy);
      return along > 0 && along < b.reach + radius && off < radius + b.radius;
    };
    const p = this.player;
    const { build } = p;
    const charged = !hostile && build.weapon === 'beam';
    this.events.push({ type: 'beam', x: b.x, y: b.y, aim: b.aim, hostile, reach: b.reach, radius: b.radius, charged });
    if (hostile) {
      if (p.invuln === 0 && this.bodies.some((o) => hits(o, PLAYER.radius))) this.hurtPlayer('beam', b.owner);
      if (b.owner === this.laws.rival) for (const c of [...this.cores]) if (hits(c, CORE.radius)) this.takeCore(c);
      return;
    }
    const { farFrom } = UPGRADE.longshot;
    const damageTo = (o: { x: number; y: number }) =>
      b.damage * (charged && dist2(b.x, b.y, o.x, o.y) >= farFrom * farFrom ? 1 + build.farGain : 1);
    for (const g of [...this.ghosts]) {
      if (!this.canHurt(g) || !hits(g, g.radius)) continue;
      if (blocksFront(g, b.aim)) {
        wearShield(this, g, damageTo(g));
        continue;
      }
      this.damageGhost(g, damageTo(g));
      if (charged && build.knocks) this.push(g, b.aim, UPGRADE.heavy.knock);
    }
    for (const c of [...this.cores]) if (hits(c, CORE.radius) && smashes(twin, c)) this.damageCore(c, damageTo(c));
  }

  private stepBeams(): void {
    const firing: Beam[] = [];
    this.beams = this.beams.filter((b) => {
      b.fuse -= this.rate;
      if (b.fuse <= 0) firing.push(b);
      return b.fuse > 0;
    });
    for (const b of firing) this.fireBeam(b);
  }

  private stepBombs(): void {
    const waiting: Bomb[] = [];
    const exploding: Bomb[] = [];
    for (const b of this.bombs) {
      const hostile = b.owner !== 0;
      const rate = hostile ? this.rate : this.ownRate;
      b.age += rate;
      const { armTicks } = UPGRADE.mines;
      const armed = b.age >= (hostile && b.homes ? COMBO.timeBomb.ghostArmTicks : armTicks);
      if (b.kind === 'mine' && armed && b.fuse === null) this.workMine(b, rate);
      if (b.fuse !== null) b.fuse -= rate;
      else if (b.age >= UPGRADE.mines.life && !b.lasting) continue;
      else if (armed && this.mineTriggered(b)) {
        b.fuse = b.fuseFrom = b.lasting ? TWIST.mines.fuse : hostile ? UPGRADE.mines.ghostFuse : 0;
        if (hostile) this.events.push({ type: 'mineTriggered', x: b.x, y: b.y });
      }
      (b.fuse !== null && b.fuse <= 0 ? exploding : waiting).push(b);
    }
    this.bombs = waiting;
    for (const b of exploding) this.explode(b);
  }

  /** Mines that pull or follow what they are after. */
  private workMine(b: Bomb, rate: number): void {
    const hostile = b.owner !== 0;
    const { pull, pullYou, pullRadius } = UPGRADE.mines;
    if (b.pulls) {
      for (const o of hostile ? [this.player] : this.ghosts.filter((g) => this.canHurt(g))) {
        if (dist2(b.x, b.y, o.x, o.y) > pullRadius * pullRadius) continue;
        this.push(o, aimAlong(b.x - o.x, b.y - o.y), (hostile ? pullYou : pull) * this.rate);
      }
    }
    if (!b.homes) return;
    const goal = hostile ? this.nearestBody(b.x, b.y) : this.nearestTarget(b.x, b.y, ARENA.w * 2);
    if (!goal) return;
    const a = aimAlong(goal.x - b.x, goal.y - b.y);
    const speed = (hostile ? COMBO.timeBomb.ghostSpeed : COMBO.timeBomb.speed) * rate;
    b.x += cosAim(a) * speed;
    b.y += sinAim(a) * speed;
  }

  private nearestTarget(
    x: number, y: number, sight: number, fits: (o: Ghost | Core) => boolean = () => true,
  ): Ghost | Core | null {
    let best: Ghost | Core | null = null;
    let nearest = sight * sight;
    const consider = (o: Ghost | Core) => {
      const d = dist2(x, y, o.x, o.y);
      if (d >= nearest || !fits(o)) return;
      nearest = d;
      best = o;
    };
    for (const g of this.ghosts) if (this.canHurt(g)) consider(g);
    for (const c of this.cores) if (c.fake === undefined) consider(c);
    return best;
  }

  private mineTriggered(b: Bomb): boolean {
    const near = (o: { x: number; y: number }, radius: number) =>
      touching(b.x, b.y, UPGRADE.mines.trigger, o.x, o.y, radius);
    if (b.lasting && this.ghosts.some((g) => g.npc?.kind === 'hunter' && !g.flying && near(g, 0))) return true;
    if (b.owner !== 0) return this.bodies.some((o) => near(o, 0));
    return (
      this.cores.some((c) => near(c, 0)) ||
      this.ghosts.some((g) => this.canHurt(g) && near(g, 0))
    );
  }

  private explode(b: Bomb): void {
    const { radius, damage } = b;
    const hostile = b.owner !== 0;
    if (b.kind === 'storm' || b.kind === 'saws') {
      const saws = b.kind === 'saws';
      // Buzzsaw starts from where the blades are, so they really seem to fly off.
      const start = saws ? bladeAngle(hostile ? this.ghostTime : this.tick) : 0;
      for (let i = 0; i < b.count; i++) {
        this.addBullet(b.x, b.y, (start + Math.floor((i * AIM_STEPS) / b.count)) & (AIM_STEPS - 1), {
          hostile, owner: b.owner, blade: saws,
          ...(saws && { radius: UPGRADE.orbital.radius, damage: COMBO.buzzsaw.damage, range: COMBO.buzzsaw.range }),
        });
      }
      this.events.push({ type: 'shot', x: b.x, y: b.y, aim: 0, hostile });
      return;
    }
    this.events.push({ type: 'explosion', x: b.x, y: b.y, radius, hostile });
    if (hostile) {
      const p = this.player;
      if (p.invuln === 0 && this.bodies.some((o) => touching(b.x, b.y, radius, o.x, o.y, PLAYER.radius))) {
        this.hurtPlayer(b.kind, b.owner);
      }
      if (b.lasting) stunHunters(this, b.x, b.y, radius);
      return;
    }
    this.damageAround(b.x, b.y, radius, damage);
  }

  private stepBullets(): void {
    const kept: Bullet[] = [];
    const { rules } = this;
    for (const b of this.bullets) {
      const rate = b.hostile ? this.rate : this.ownRate;
      if (b.back && b.from) {
        if (this.arrives(b, b.from)) continue;
      } else this.steer(b);
      b.x += b.vx * rate;
      b.y += b.vy * rate;
      b.ticksLeft -= rate;
      b.flown += rate;
      if (b.ticksLeft < 0) {
        if (!b.returns) continue;
        this.turnBack(b);
      }
      for (const t of rules) kept.push(...t.meets(b));
      const { x0, y0, x1, y1 } = this.field;
      const inside = b.x > x0 && b.y > y0 && b.x < x1 && b.y < y1;
      if (!inside) {
        if (b.bounces > 0) {
          this.bounce(b);
          if (b.build.combos.has('pinball') && !b.split) kept.push(this.splitOff(b));
        } else if (b.returns) this.turnBack(b);
        else continue;
      }
      const used = b.hostile
        ? this.hitsPlayer(b) || (b.owner === this.laws.rival && this.robs(b))
        : (b.wild && this.hitsPlayer(b)) || this.hitsTarget(b);
      if (used) continue;
      kept.push(b);
    }
    this.bullets = kept;
  }

  setAim(b: Bullet, aim: number): void {
    const speed = this.bulletSpeed(b.hostile) * b.pace;
    b.aim = aim & (AIM_STEPS - 1);
    b.vx = cosAim(b.aim) * speed;
    b.vy = sinAim(b.aim) * speed;
  }

  /** Boomerang: flies back to where it was fired, for as long as it flew out, and can hit everything again. */
  private turnBack(b: Bullet): void {
    b.returns = false;
    if (b.from) {
      b.back = true;
      b.bounces = 0;
      b.pierced = [];
      b.ticksLeft = WEAPON.blade.back;
      return;
    }
    const { x0, y0, x1, y1 } = this.field;
    b.x = clamp(b.x, x0 + 1, x1 - 1);
    b.y = clamp(b.y, y0 + 1, y1 - 1);
    b.ticksLeft = b.flown;
    b.pierced = b.build.pierces ? [] : null;
    this.setAim(b, aimAlong(b.homeX - b.x, b.homeY - b.y));
  }

  /** A Boomerang blade on its way back. True once it is home, or has nobody to go home to. */
  private arrives(b: Bullet, home: Ship): boolean {
    if ('alive' in home && !home.alive) return true;
    if (!touching(b.x, b.y, WEAPON.blade.catch, home.x, home.y, 0)) {
      this.setAim(b, aimAlong(home.x - b.x, home.y - b.y));
      return false;
    }
    if (b.again) {
      Object.assign(b, { again: false, back: false, returns: true, pierced: [], bounces: b.build.bounces });
      b.ticksLeft = Math.round(b.build.range / (this.bulletSpeed(b.hostile) * b.pace));
      this.setAim(b, home.aim);
      return false;
    }
    if (!b.hostile) {
      this.player.fireCooldown = 0;
      this.events.push({ type: 'caught', x: home.x, y: home.y });
    }
    return true;
  }

  /** Pinball: the bullet veers one way and its new twin the other. */
  private splitOff(b: Bullet): Bullet {
    b.split = true;
    const twin: Bullet = { ...b, pierced: b.pierced && [...b.pierced] };
    this.setAim(b, b.aim + COMBO.pinball.spread);
    this.setAim(twin, twin.aim - COMBO.pinball.spread);
    return twin;
  }

  /** Turns a bullet towards what it is after, but only if that is still ahead of it. */
  private steer(b: Bullet): void {
    const { build } = b;
    const turn = b.hostile ? Math.floor(build.hostileTurn * this.rate) : build.turn;
    if (turn === 0) return;
    const ahead = (o: { x: number; y: number }) => (o.x - b.x) * b.vx + (o.y - b.y) * b.vy > 0;
    const goal = b.hostile
      ? [this.nearestBody(b.x, b.y)].find(ahead) ?? null
      : this.nearestTarget(b.x, b.y, build.sight, (o) => ahead(o) && !b.pierced?.includes(o));
    if (goal) this.setAim(b, turnAim(b.aim, aimAlong(goal.x - b.x, goal.y - b.y), turn));
  }

  private bounce(b: Bullet): void {
    b.bounces--;
    const { x0, y0, x1, y1 } = this.field;
    if (b.x <= x0 || b.x >= x1) {
      b.x = b.x <= x0 ? 2 * x0 - b.x : 2 * x1 - b.x;
      b.vx = -b.vx;
      b.aim = (AIM_STEPS / 2 - b.aim) & (AIM_STEPS - 1);
    }
    if (b.y <= y0 || b.y >= y1) {
      b.y = b.y <= y0 ? 2 * y0 - b.y : 2 * y1 - b.y;
      b.vy = -b.vy;
      b.aim = -b.aim & (AIM_STEPS - 1);
    }
    b.damage *= 1 + b.build.bounceGain;
    let left = b.build.bounceRange;
    if (this.laws.bounces > 0) {
      const { keeps, rangeAfter } = TWIST.bounce;
      b.pace *= keeps;
      b.vx *= keeps;
      b.vy *= keeps;
      b.wild = !b.hostile;
      left = Math.max(left, rangeAfter);
    }
    // Enough range left for the bounce to matter.
    b.ticksLeft = Math.max(b.ticksLeft, Math.round(left / (this.bulletSpeed(b.hostile) * b.pace)));
    this.events.push({ type: 'bounce', x: b.x, y: b.y });
  }

  private hitsPlayer(b: Bullet): boolean {
    const p = this.player;
    // Yours are wider for what you aim at, not for you.
    const radius = b.radius - (b.hostile ? 0 : BULLET.wider);
    if (b.hostile && this.decoy && touching(b.x, b.y, b.radius, this.decoy.x, this.decoy.y, ULTIMATE.decoy.radius)) {
      this.events.push({ type: 'blocked', x: b.x, y: b.y });
      return true;
    }
    // In overdrive you are gone before a bullet arrives.
    if (p.invuln > 0 || (b.hostile && this.drops.has('speed'))) {
      b.nearMiss = b.nearMiss === 'closing' ? 'none' : b.nearMiss; // no risk, no reward
      return false;
    }
    if (this.bodies.some((o) => touching(b.x, b.y, radius, o.x, o.y, PLAYER.radius))) {
      this.hurtPlayer(!b.hostile ? 'own' : b.blade ? 'saws' : 'bullet', b.owner);
      return true;
    }
    if (b.hostile && b.nearMiss !== 'counted') {
      const close = touching(b.x, b.y, b.radius + NEAR_MISS_MARGIN, p.x, p.y, PLAYER.radius);
      const leaving = (b.x - p.x) * b.vx + (b.y - p.y) * b.vy > 0;
      if (close && !leaving) b.nearMiss = 'closing';
      else if (leaving && b.nearMiss === 'closing') {
        b.nearMiss = 'counted';
        this.onNearMiss(b);
      }
    }
    return false;
  }

  onNearMiss(b: { x: number; y: number }): void {
    this.stats.nearMisses++;
    this.addScore(SCORE.nearMiss);
    this.events.push({ type: 'nearMiss', x: b.x, y: b.y });
    const before = this.streakBonus;
    this.streak++;
    this.stats.streak = Math.max(this.stats.streak, this.streak);
    if (this.streakBonus > before) this.events.push({ type: 'streak', x: b.x, y: b.y, bonus: this.streakBonus });
    this.addCharge();
    const { slowTicks } = this.player.build;
    if (this.slowCooldown === 0 && slowTicks > 0) {
      this.slowTicks = slowTicks;
      this.slowCooldown = UPGRADE.bulletTime.cooldown;
      this.events.push({ type: 'bulletTime' });
    }
  }

  /** A rival's bullet smashes cores as well, and what it smashes is not yours. */
  private robs(b: Bullet): boolean {
    for (const c of this.cores) {
      if (c.fake !== undefined) continue;
      if (!touching(b.x, b.y, b.radius, c.x, c.y, CORE.radius)) continue;
      c.hp -= b.damage;
      if (c.hp > 0) this.events.push({ type: 'coreHit', x: c.x, y: c.y });
      else this.takeCore(c);
      return !b.pierced;
    }
    return false;
  }

  /** Your rival gets this one. */
  private takeCore(c: Core): void {
    if (c.fake !== undefined) {
      this.surprises?.setOff(c);
      return;
    }
    this.removeCore(c, 'coreTaken');
    if (this.laws.reversed) this.progress++;
  }

  /** True if the bullet is used up. */
  private hitsTarget(b: Bullet): boolean {
    for (const g of this.ghosts) {
      if (!g.alive || g.dashing || g.ally > 0 || b.pierced?.includes(g)) continue;
      if (!touching(b.x, b.y, b.radius, g.x, g.y, g.radius)) continue;
      if (g.shielded || blocksFront(g, b.aim)) {
        this.events.push({ type: 'blocked', x: b.x, y: b.y });
        if (!g.shielded) wearShield(this, g, this.damageOf(b));
        return true;
      }
      this.damageGhost(g, this.damageOf(b), b.thrown);
      if (b.build.knocks) this.push(g, b.aim, UPGRADE.heavy.knock);
      if (this.usedUp(b, g, !g.alive)) return true;
    }
    for (const c of [...this.cores]) {
      if (b.pierced?.includes(c) || !smashes(b.twin, c)) continue;
      if (!touching(b.x, b.y, b.radius, c.x, c.y, CORE.radius)) continue;
      this.damageCore(c, this.damageOf(b));
      if (this.usedUp(b, c, c.hp <= 0)) return true;
    }
    return false;
  }

  private damageOf(b: Bullet): number {
    const far = b.flown * BULLET.speed >= UPGRADE.longshot.farFrom;
    return b.damage * (far ? 1 + b.build.farGain : 1);
  }

  /** After a hit: the bullet goes on if it pierces, or if it has a new target to go for. */
  private usedUp(b: Bullet, target: Ghost | Core, killed: boolean): boolean {
    const { build } = b;
    if (b.pierced) {
      b.pierced.push(target);
      b.damage = Math.max(build.damage * UPGRADE.piercer.minDamageShare, b.damage * (1 + build.pierceGain));
    }
    const next = killed && build.retargets
      ? this.nearestTarget(b.x, b.y, build.sight, (o) => !b.pierced?.includes(o))
      : null;
    if (!next) return !b.pierced;
    this.setAim(b, aimAlong(next.x - b.x, next.y - b.y));
    b.ticksLeft = Math.max(b.ticksLeft, Math.round(build.sight / BULLET.speed));
    return false;
  }

  /** Where a ship's blades are at this point of its own time. */
  private bladesOf(ship: Ship, time: number): { x: number; y: number }[] {
    const { blades } = ship.build;
    if (blades === 0 || ship.bladesOut > 0) return [];
    return Array.from({ length: blades }, (_, i) => {
      const a = bladeAngle(time, i, blades);
      return {
        x: ship.x + cosAim(a) * UPGRADE.orbital.distance,
        y: ship.y + sinAim(a) * UPGRADE.orbital.distance,
      };
    });
  }

  private cutBullets(blades: { x: number; y: number }[], radius: number, hostile: boolean): void {
    this.bullets = this.bullets.filter((b) => {
      if (b.hostile !== hostile || b.blade) return true;
      if (!blades.some((o) => touching(o.x, o.y, radius, b.x, b.y, b.radius))) return true;
      this.events.push({ type: 'blocked', x: b.x, y: b.y });
      return false;
    });
  }

  private stepBlades(): void {
    const { rehitTicks } = UPGRADE.orbital;
    const p = this.player;
    const radius = p.build.bladeRadius;
    const own = this.bladesOf(p, this.tick);
    for (const { x, y } of own) {
      for (const g of this.ghosts) {
        if (!this.canHurt(g) || this.tick < g.bladeReady) continue;
        if (!touching(x, y, radius, g.x, g.y, g.radius)) continue;
        g.bladeReady = this.tick + rehitTicks;
        this.damageGhost(g, p.build.bladeDamage);
      }
      for (const c of [...this.cores]) {
        if (this.tick < c.bladeReady || !touching(x, y, radius, c.x, c.y, CORE.radius)) continue;
        c.bladeReady = this.tick + rehitTicks;
        this.damageCore(c, p.build.bladeDamage);
      }
    }
    if (own.length > 0 && p.build.bladesCutBullets) this.cutBullets(own, radius, true);
    for (const g of this.ghosts) {
      if (!g.alive || g.flying || g.ally > 0) continue;
      // ghostTime has already moved on this step, so step back to where ghosts are drawn.
      const blades = this.bladesOf(g, this.ghostTime - this.rate);
      if (blades.length > 0 && g.build.bladesCutBullets) this.cutBullets(blades, g.build.bladeRadius, false);
      for (const { x, y } of blades) {
        if (p.invuln === 0 && this.bodies.some((o) => touching(x, y, g.build.bladeRadius, o.x, o.y, PLAYER.radius))) {
          this.hurtPlayer('blade', g.round);
        }
      }
    }
  }

  private checkContact(): void {
    const p = this.player;
    for (const g of this.ghosts) {
      if (p.invuln > 0) return;
      const hit = g.alive && !g.flying && g.ally === 0
        && this.bodies.find((o) => touching(o.x, o.y, PLAYER.radius, g.x, g.y, g.radius));
      if (!hit) continue;
      this.hurtPlayer('touch', g.round);
      // Thrown back, so it is not on you again the moment you can be hurt.
      if (g.npc) this.push(g, aimAlong(g.x - hit.x, g.y - hit.y), BRAIN.knock);
    }
  }

  hurtPlayer(how: Hurt['how'], owner: number): void {
    const p = this.player;
    if (p.guard) {
      p.invuln = p.build.shieldInvuln;
      this.breakShield(p, 0);
      return;
    }
    p.invuln = PLAYER.hurtInvulnTicks;
    this.lastHurt = { how, owner };
    p.hearts--;
    this.streak = 0;
    this.events.push({ type: 'playerHit', x: p.x, y: p.y });
  }

  /** thrown: by a bullet you had caught. */
  damageGhost(g: Ghost, damage: number, thrown = false): void {
    if (g.guard) {
      this.breakShield(g, g.round);
      return;
    }
    g.hp -= damage * (this.bossStunned ? BOSS.charge.stunDamageScale : 1);
    const { x, y, round } = g;
    if (g.hp > 0) {
      this.events.push({ type: 'ghostHit', x, y, round });
      return;
    }
    g.alive = false;
    if (thrown) this.turn(g);
    // Its mines and warnings go with it.
    this.bombs = this.bombs.filter((b) => b.owner !== round);
    this.beams = this.beams.filter((b) => b.owner !== round);
    const { boss } = this;
    if (boss?.titan && g.role === 'titan') {
      this.breakPiece(boss, boss.titan, g);
      return;
    }
    if (boss && (g.role === 'heart' || g.role === 'shadow')) {
      this.addScore(g.role === 'heart' ? SCORE.bossHeart : SCORE.bossShadow);
      if (g.role === 'heart' && this.round >= ROUND.final) this.raiseShadow(boss);
      else {
        boss.defeated = true;
        this.stats.bosses++;
        this.events.push({ type: 'bossKilled', x, y });
      }
      return;
    }
    const yours = boss !== null && g.role === 'self';
    const { cores, score } = yours ? { cores: 0, score: SCORE.bossSelf } : enemyKilled(this, g);
    this.events.push({ type: 'ghostKilled', x, y, round, worth: this.laws.reversed || boss ? 0 : cores });
    this.stats.ghosts++;
    this.addCharge();
    this.onKill(g);
    this.addScore(score);
    if (this.laws.swaps && (yours || g.role === 'ghost')) this.swapWith(g);
    for (const t of this.rules) t.killed(g);
    if (!yours) {
      this.addProgress(cores);
      return;
    }
    if (!boss || boss.selves.some((o) => o.alive)) return;
    boss.heart.shielded = false;
    boss.exposedAt = Math.floor(this.ghostTime);
    this.events.push({ type: 'bossExposed', x: boss.heart.x, y: boss.heart.y });
    this.startMove(boss, boss.exposedAt, 0);
  }

  /** It flies the next round on your side, if there is one to fly. */
  private turn(g: Ghost): void {
    const { round, x, y } = g;
    if (!this.mode.timed || !this.tracks.some((t) => t === g.track) || this.round === this.mode.final) return;
    if (this.turned.length >= FRIEND.most || this.turned.includes(round)) return;
    this.turned.push(round);
    this.events.push({ type: 'turned', x, y, round });
  }

  private breakPiece(boss: Boss, titan: Titan, g: Ghost): void {
    titan.broken(g);
    this.addScore(TITAN.partScore);
    this.addCharge();
    this.onKill(g);
    for (const t of this.rules) t.killed(g);
    if (!titan.beaten) {
      this.events.push({ type: 'bossPiece', x: g.x, y: g.y, round: g.round });
      return;
    }
    // What is left of it, and everyone it sent, goes too.
    for (const o of this.ghosts) o.alive = false;
    this.addScore(TITAN.score);
    if (this.mode.id === 'rush') this.addScore(Math.max(0, RUSH.par - this.tick) * RUSH.perTick);
    boss.defeated = true;
    this.stats.bosses++;
    this.events.push({ type: 'bossKilled', x: g.x, y: g.y });
  }

  /** What upgrades make of a dead ghost. */
  private onKill(g: Ghost): void {
    const p = this.player;
    if (p.build.killsRefillDash) p.dashCooldown = 0;
    if (p.build.killsSpeedUp) p.haste = UPGRADE.glass.hasteTicks;
    if (p.build.combos.has('timeBomb') && this.slowTicks > 0) this.dropMine({ ...p, x: g.x, y: g.y }, 0, true);
    else if (g.build.combos.has('timeBomb')) this.dropMine(g, g.round, true);
  }

  /** You end up where the broken ghost was, untouchable for a moment. */
  private swapWith(g: Ghost): void {
    const p = this.player;
    this.events.push({ type: 'swap', x: g.x, y: g.y, fromX: p.x, fromY: p.y });
    p.x = clamp(g.x, PLAYER.radius, ARENA.w - PLAYER.radius);
    p.y = clamp(g.y, PLAYER.radius, ARENA.h - PLAYER.radius);
    p.invuln = Math.max(p.invuln, this.mode.id === 'classic' ? SWAP.invulnTicks : TWIST.swap.safe);
  }

  damageCore(c: Core, damage: number): void {
    if (c.fake !== undefined) {
      this.surprises?.setOff(c);
      return;
    }
    c.hp -= damage;
    if (c.hp > 0) {
      this.events.push({ type: 'coreHit', x: c.x, y: c.y });
      return;
    }
    const at = this.cores.indexOf(c);
    if (at < 0) return; // something else got it in the same tick
    this.cores.splice(at, 1);
    this.events.push({ type: 'coreSmashed', x: c.x, y: c.y });
    this.stats.cores++;
    const worth = this.special?.coreValue ?? 1;
    this.addScore(SCORE.core * worth);
    this.addProgress(worth);
    for (const t of this.rules) t.smashed(c);
    if (!c.extra) this.nextCore();
  }

  /** Cores for something other than a core or a kill. */
  award(cores: number): void {
    this.addScore(SCORE.core * cores);
    this.addProgress(cores);
  }

  private addCharge(): void {
    if (this.unleashing || this.ultimateLeft > 0 || this.charge >= ULTIMATE.charge) return;
    this.charge = Math.min(ULTIMATE.charge, this.charge + (this.special?.charge ?? 1));
    if (this.charge === ULTIMATE.charge) this.events.push({ type: 'ultimateReady' });
  }

  private addScore(points: number): void {
    const earned = Math.round(points * this.multiplier * (1 + this.streakBonus) * this.difficulty.scoreScale);
    this.score += earned;
    this.stats.roundScores[this.round - 1] = (this.stats.roundScores[this.round - 1] ?? 0) + earned;
  }

  private addProgress(amount: number): void {
    if (this.laws.reversed) return; // that one counts for your past self
    if (this.boss) return; // whoever a boss sends does not count
    const before = this.progress;
    this.progress += amount;
    this.depth += amount;
    if (before < this.quota && this.progress >= this.quota) this.events.push({ type: 'quotaMet' });
  }
}
