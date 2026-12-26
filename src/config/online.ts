import type { ArenaId } from './arenas';
import { TICK_RATE } from './balance';
import type { UltimateId } from './ships';
import type { UpgradeId, UpgradeKind } from './upgrades';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Bump whenever a change here or in sim/online would make two phones work out different fights. */
export const ONLINE_VERSION = 3;

export const NET = {
  players: 4,
  /** Your own input waits this many ticks, so that it often arrives before it is needed. */
  delay: 2,
  /** With three or four players a guess goes wrong more often, so from this ping on inputs wait longer. */
  far: { ping: 90, near: 70, delay: 4 },
  /** How far you play on without hearing from somebody before the match waits. */
  mostAhead: 30,
  sendEveryMs: 30,
  /** Someone who is silent for this long is out of the match. */
  lostMs: 10_000,
  /** The same for someone the server says has left or reloaded the page. */
  leftMs: 1500,
} as const;

export type OnlineModeId = 'possession' | 'heist' | 'boss';

export interface OnlineMode {
  id: OnlineModeId;
  name: string;
  /** How many can play. */
  players: readonly number[];
  who: string;
  pitch: string;
}

export const ONLINE_MODES: Readonly<Record<OnlineModeId, OnlineMode>> = {
  possession: {
    id: 'possession', name: 'Possession', players: [3, 4], who: '3 or 4 players',
    pitch: 'Everyone for themselves. Die, and you haunt the arena as a ghost. Kill somebody to come back.',
  },
  heist: {
    id: 'heist', name: 'Heist', players: [2, 4], who: '1 vs 1 or 2 vs 2',
    pitch: 'Fill your vault with cores, or raid theirs. Your past selves come back each round as your crew.',
  },
  boss: {
    id: 'boss', name: 'Be the boss', players: [2, 3, 4], who: '1 vs 3, or fewer',
    pitch: 'One of you is a huge boss with an arsenal. The others have to bring it down before time runs out.',
  },
};
export const ONLINE_MODE_IDS = Object.keys(ONLINE_MODES) as OnlineModeId[];
export const isOnlineMode = (id: unknown): id is OnlineModeId => ONLINE_MODE_IDS.some((known) => known === id);

/** Every ship online. Ships fly and dash as in the rest of the game, see PLAYER and BULLET in balance.ts. */
export const FIGHTER = {
  health: 100,
  bullet: 15,
  /** Slower than in the rest of the game, so that a fight between ships lasts long enough to turn around. */
  cooldown: sec(0.2),
  /** No bullet does more than this, whatever the upgrades: at least four hits to bring a ship down. */
  mostBullet: 26,
  /** Health comes back after this long without being hit, at this much a tick. */
  healAfter: sec(5),
  heal: perSec(10),
  safe: sec(1.5),
  /** After an explosion, so that two at once do not count twice. */
  shaken: sec(0.5),
} as const;

export const PHASES = {
  pick: sec(12),
  ready: sec(3),
  /** After the pause at half health of the boss. */
  readyAgain: sec(1.5),
  rest: sec(4),
} as const;

/** Bullets of past selves are slower than those of players, as in the rest of the game. */
export const PAST = { bulletSpeed: 0.6, health: 60, radius: 14 } as const;

export const POSSESSION = {
  /** Everyone is against everyone here, so ships take more. */
  health: 200,
  /** Rounds to win. */
  wins: 2,
  mostRounds: 6,
  /** Ghosts fly this much faster than ships. */
  ghostSpeed: 1.35,
  /** Before a new ghost can take something over, and between one thing and the next. */
  wait: sec(1.5),
  /** How near a thing has to be to be taken over. */
  reach: 90,
  /** The share of its health a ship comes back with. */
  back: 0.5,
  /** A push into the edge still counts as your kill for this long. */
  credit: sec(3),
  hold: sec(8),
  returns: sec(7),
  chaser: { count: 3, health: 60, radius: 15, speed: perSec(265), hit: 25, again: sec(0.7), lunge: perSec(760), lungeTicks: sec(0.22), rest: sec(1.1) },
  sniper: { count: 2, health: 45, radius: 15, speed: perSec(130), hit: 35, warn: sec(0.5), rest: sec(1.2), pace: perSec(1380), range: 1500, radiusShot: 6 },
  mine: { count: 5, radius: 14, fuse: sec(0.55), blast: 115, hit: 35 },
  laser: { count: 4, radius: 16, warn: sec(0.8), sweep: sec(3), turn: 3, hit: 25 },
  /** The arena shrinks to nothing. Being outside hurts all the time. */
  edge: { from: sec(12), until: sec(85), burn: perSec(16) },
} as const;

export const HEIST = {
  rounds: 5,
  roundTicks: sec(40),
  /** If it is level at the end, the next one to be ahead wins. */
  overtime: sec(30),
  vault: { x: 105, y: 360, radius: 82 },
  /** Where cores lie, and how long until the next one does. */
  nodes: [[640, 110], [640, 360], [640, 610], [420, 190], [420, 530], [860, 190], [860, 530]],
  refill: sec(6),
  grab: 30,
  carry: 3,
  crewCarry: 1,
  /** Each core you carry slows you by this share. */
  weight: 0.07,
  /** How long it takes to pull a core out of the rival's vault. */
  raid: sec(0.8),
  /** Cores of a broken ship stay on the floor for this long. */
  loose: sec(10),
  down: sec(4),
  /** Crew shoot at a rival this near instead of where you aimed then. */
  crewSight: 260,
  /** One a round, in the middle. Too heavy to dash with, and your past selves leave it alone. */
  gold: { x: 640, y: 360, from: sec(12), warn: sec(3), worth: 5, weight: 0.35, grab: 38 },
} as const;

export const BOSS = {
  ticks: sec(150),
  /** For one, two and three rivals. */
  health: [2400, 6000, 10500],
  /** Each of those rivals. */
  hunters: [320, 240, 210],
  radius: 46,
  speed: perSec(165),
  /** The share of its speed that is left while it does anything but charge. */
  busy: 0.5,
  /** Time to read what the buttons do before the first fight. */
  brief: sec(6),
  energy: 100,
  refill: perSec(10),
  /** Between the end of one attack and the next. */
  recover: sec(0.9),
  /** The weak spot after an attack: how long, how wide in aim steps to either side, and times the damage. */
  weak: { ticks: sec(2.6), wide: 190, scale: 2.5 },
  /** What the armour lets through elsewhere. */
  armour: 0.4,
  ram: { hit: 15, again: sec(0.8), push: 9 },
  /** What its aim follows stops moving this long before the attack, so that everybody can still get away. */
  lock: sec(0.35),
  /** The plain attack: free, as often as you like, and it opens no weak spot. turn: how little the shells bend, in aim steps. */
  cannon: { warn: sec(0.2), rest: sec(0.75), shells: 3, spread: 24, speed: perSec(500), range: 950, radius: 12, hit: 10, turn: 1 },
  /** Two waves, the second one through the gaps of the first. */
  ring: { warn: sec(0.65), bullets: 22, again: sec(0.45), speed: perSec(320), range: 760 },
  charge: { warn: sec(0.8), speed: perSec(980), hit: 35, stun: sec(1.8), most: sec(1.5) },
  laser: { warn: sec(0.9), sweep: sec(2.8), turn: 2.4, hit: 20 },
  hole: { warn: sec(0.8), ticks: sec(3.5), radius: 290, pull: 2.9, core: 34, hit: 15, again: sec(0.5) },
  summon: { warn: sec(0.7), chasers: 4, health: 30, speed: perSec(190), radius: 13, hit: 15, guard: { health: 180, radius: 24, away: 92, ticks: sec(14) } },
  mines: { warn: sec(0.8), count: 6, life: sec(14), trigger: 46, blast: 85, hit: 25, fuse: sec(0.4), spread: 270, apart: 110 },
  dark: { warn: sec(0.7), ticks: sec(5), sight: 165 },
  cage: { warn: sec(0.85), radius: 62, inside: 40, health: 120, ticks: sec(8), alone: sec(2.5) },
  past: { warn: sec(1), ticks: sec(10) },
  /** Stay this near to a downed ship for this long to bring it back with this much health. */
  revive: { reach: 70, ticks: sec(3), health: 50 },
} as const;

export type AttackId = 'cannon' | 'ring' | 'charge' | 'laser' | 'hole' | 'summon' | 'mines' | 'dark' | 'cage' | 'past';

export interface Attack {
  id: AttackId;
  name: string;
  help: string;
  /** Energy. */
  cost: number;
}

export const ATTACKS: Readonly<Record<AttackId, Attack>> = {
  cannon: { id: 'cannon', name: 'Cannon', help: 'Hold to fire three big shells where you aim.', cost: 0 },
  charge: { id: 'charge', name: 'Charge', help: 'Ram everyone in your way. Hitting a wall stuns you.', cost: 28 },
  ring: { id: 'ring', name: 'Bullet ring', help: 'Two waves of bullets fly out all around you.', cost: 30 },
  laser: { id: 'laser', name: 'Laser', help: 'A long beam. Keep aiming to steer it.', cost: 35 },
  hole: { id: 'hole', name: 'Black hole', help: 'Opens under the player with the red ring and pulls everyone in.', cost: 38 },
  summon: { id: 'summon', name: 'Summon', help: 'Four Chasers one time, a bodyguard the next.', cost: 38 },
  mines: { id: 'mines', name: 'Minefield', help: 'Six hidden mines around the player with the red ring.', cost: 30 },
  dark: { id: 'dark', name: 'Blackout', help: 'For 5 seconds the others see only what is close.', cost: 32 },
  cage: { id: 'cage', name: 'Cage', help: 'Locks in the player with the red ring until a friend breaks it open.', cost: 34 },
  past: { id: 'past', name: 'Your past', help: 'Copies of the others repeat their last 10 seconds on your side.', cost: 0 },
};
/** The boss picks two of these before the match. */
export const EXTRA_ATTACKS = ['laser', 'ring', 'hole', 'summon', 'mines', 'dark', 'cage'] as const satisfies readonly AttackId[];
export type ExtraAttackId = (typeof EXTRA_ATTACKS)[number];
export const FIRST_ATTACKS: readonly ExtraAttackId[] = ['laser', 'hole'];
export const ATTACK_PICKS = 2;
export const areAttacks = (ids: unknown): ids is ExtraAttackId[] => Array.isArray(ids) && ids.length === ATTACK_PICKS
  && new Set(ids).size === ATTACK_PICKS && ids.every((id) => EXTRA_ATTACKS.some((known) => known === id));

/** What each ship can do once its ultimate is charged. Nothing here takes a quarter of anybody's health. */
export const ULTS = {
  /** Charges by itself in this long. */
  charge: sec(40),
  /** A plain bullet that hits a ship makes it this much sooner. Everything else is worth less. */
  hit: sec(1), boss: 0.25, body: 0.25,
  nova: { radius: 230, hit: 25, boss: 160, push: 16 },
  decoy: { ticks: sec(4), health: 75, blast: 130, hit: 25, boss: 130 },
  /** Whoever stands still takes less, so that nobody dies in it. */
  stop: { ticks: sec(2), boss: sec(1), radius: 270, share: 0.5 },
  betrayal: { ticks: sec(6), health: 75, radius: 260, every: sec(0.45), speed: perSec(190), near: 200, range: 420 },
} as const;

export const ULT_HELP: Readonly<Record<UltimateId, string>> = {
  nova: 'Clears bullets and blasts everyone near you away.',
  decoy: 'You vanish for 4 seconds while a fake you flies on. Then it blows up.',
  stop: 'Rivals near you and their bullets stand still for 2 seconds.',
  betrayal: 'Bullets near you turn on your rivals, and a copy of you fights for you for 6 seconds.',
};

/** Embers is missing: with four paths on fire there would be nowhere left to fly. */
export const ONLINE_ARENAS = ['bumpers', 'wormholes', 'clockwork', 'grinder'] as const satisfies readonly ArenaId[];
export type OnlineArenaId = (typeof ONLINE_ARENAS)[number];
export const isOnlineArena = (id: unknown): id is OnlineArenaId => ONLINE_ARENAS.some((known) => known === id);

/** What is different about the arenas online. The rest is in arenas.ts. */
export const PLACES = {
  /** The middle stays free for the golden core. */
  bumpers: [[640, 235, 44], [640, 485, 44], [330, 360, 36], [950, 360, 36]],
  /** How often a bullet can bounce off them or go through a wormhole. */
  bends: 5,
  burst: 12, hand: 15, teeth: 15,
  /** Until the arena hurts the same ship again. */
  again: sec(0.7),
} as const;

/** The game's upgrades, retuned for fights between friends. Lists hold one value per level. */
export const GEAR = {
  offers: 3,
  levels: 2,
  split: { bullets: [3, 5], damage: 0.45, spread: 26 },
  rapid: { cooldown: [9, 7] },
  longshot: { range: [1.45, 1.9] },
  heavy: { damage: [1.45, 1.75], radius: [12, 15], kick: 2.5, slower: 1.35 },
  ricochet: { bounces: [1, 2] },
  piercer: { damage: [1, 1.25] },
  seeker: { turn: [3, 5], sight: 190 },
  tail: { damage: 0.7 },
  mines: { count: [1, 2], arm: sec(0.4), life: sec(7), trigger: 46, blast: 85, hit: 25, fuse: sec(0.25) },
  blast: { radius: [90, 125], hit: 20 },
  orbital: { blades: [1, 2], away: 54, radius: 11, hit: 12, again: sec(0.45), turn: 14 },
  shield: { back: [sec(14), sec(8)] },
} as const;

export interface Gear {
  id: UpgradeId;
  kind: UpgradeKind;
  name: string;
  help: readonly [string, string];
}

export const GEARS: readonly Gear[] = [
  { id: 'split', kind: 'weapon', name: 'Split shot', help: ['Fire three weaker bullets in a fan.', 'Fire five bullets.'] },
  { id: 'rapid', kind: 'weapon', name: 'Rapid fire', help: ['You shoot a third faster.', 'You shoot faster still.'] },
  { id: 'longshot', kind: 'weapon', name: 'Long shot', help: ['Your bullets fly 45% farther.', 'They fly almost twice as far as normal.'] },
  { id: 'heavy', kind: 'weapon', name: 'Heavy shot', help: ['Big bullets that hit harder, but you shoot slower and get kicked back.', 'Even bigger bullets.'] },
  { id: 'ricochet', kind: 'weapon', name: 'Ricochet', help: ['Your bullets bounce off walls once.', 'Your bullets bounce twice.'] },
  { id: 'piercer', kind: 'weapon', name: 'Piercer', help: ['Your bullets go through targets.', '25% more damage.'] },
  { id: 'seeker', kind: 'weapon', name: 'Seeker', help: ['Your bullets curve towards targets.', 'They curve more.'] },
  { id: 'tail', kind: 'weapon', name: 'Tail gun', help: ['Every shot also fires one behind you.', 'You shoot to both sides too.'] },
  { id: 'mines', kind: 'dash', name: 'Mines', help: ['Each dash drops a mine.', 'Two mines per dash.'] },
  { id: 'blast', kind: 'dash', name: 'Blast dash', help: ['Your dash ends in an explosion.', 'A bigger explosion.'] },
  { id: 'orbital', kind: 'defence', name: 'Orbital', help: ['A blade circles you and cuts what it touches.', 'Two blades.'] },
  { id: 'shield', kind: 'defence', name: 'Shield', help: ['Blocks one hit. It is back after 14 seconds.', 'It is back after 8 seconds.'] },
];
export const gearOf = (id: UpgradeId): Gear => GEARS.find((g) => g.id === id)!;
