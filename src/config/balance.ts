/** Every gameplay number lives here. Distances are arena pixels, times are ticks. */
export const TICK_RATE = 60;
const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Bump whenever a change here or in sim/ would make old run logs replay differently. */
export const RULES_VERSION = 7;

export const ARENA = { w: 1280, h: 720 } as const;

export const ROUND = {
  ticks: sec(25),
  /** Every fifth round is a boss. Beating the one in this round wins the run. */
  bossEvery: 5,
  final: 10,
  maxGhosts: 8, // after this the oldest ghost makes way
  /** Rounds 1 to 9. Endless rounds add quotaStep each. Boss rounds have no quota. */
  quotas: [10, 14, 18, 22, 0, 24, 26, 28, 30],
  quotaStep: 2,
  /** Taken off every quota, on every difficulty, after its own scaling. */
  quotaCut: 2,
} as const;

export const isBossRound = (round: number): boolean => round % ROUND.bossEvery === 0;

export function quotaFor(round: number): number {
  if (isBossRound(round)) return 0;
  const listed = ROUND.quotas.length;
  return round <= listed
    ? ROUND.quotas[round - 1]!
    : ROUND.quotas[listed - 1]! + (round - listed) * ROUND.quotaStep;
}

export const PLAYER = {
  hearts: 3,
  radius: 14,
  speed: perSec(310),
  dashSpeed: perSec(1050),
  dashTicks: sec(0.15),
  dashCooldown: sec(0.9),
  hurtInvulnTicks: sec(1.2),
  startInvulnTicks: sec(1),
} as const;

export const BULLET = {
  radius: 5,
  damage: 2,
  speed: perSec(780),
  // Limited range is what forces you to move, and so makes ghosts that move.
  range: 400,
  cooldown: sec(0.13),
  muzzle: 18,
} as const;

export const GHOST = {
  hp: 6,
  /** Killing one counts as this many cores. */
  coreValue: 3,
  radius: 14,
  bulletSpeedScale: 0.6,
} as const;

export const CORE = {
  hp: 4,
  radius: 16,
  onScreen: 5,
  wallMargin: 60,
  minPlayerDist: 280,
  minCoreDist: 110,
} as const;

export const BOSS = {
  heartRadius: 30,
  selfHp: (round: number) => 20 + round * 3,
  heartHp: (round: number) => round * 32 - 50,
  /** More of you to break means more time to do it. */
  roundTicks: (selves: number) => sec(30 + 5 * selves),
  orbit: 78,
  orbitStep: 3, // aim steps per tick
  speed: perSec(130),
  exposedSpeed: perSec(95),
  wallMargin: 130,
  graceTicks: sec(1.5),
  /** In the 'turns' attack your past selves shoot one at a time, for this long each. */
  turnTicks: sec(1.5),
  aimStep: 12, // how fast it turns to follow you, in aim steps per tick
  minShotGap: 14,
  maxShotGap: 45, // even a self who never fired back then shoots this often
  ring: { every: 75, bullets: (round: number) => 12 + Math.floor(round / 5) * 2, range: 640 },
  exposedShotEvery: 25,
  outroTicks: sec(1),
  /** The attacks it cycles through: while shielded, then with its heart bare. */
  shieldedMoves: ['turns', 'charge', 'scatter', 'turns', 'crossfire'],
  exposedMoves: ['rings', 'charge', 'crossfire', 'charge'],
  turnsTicks: sec(3),
  ringsTicks: sec(3.5),
  crossfire: { warn: sec(0.75), fire: sec(3.5), gap: 11, orbitStep: 4, arms: 4, range: 640 },
  /** Aims, locks its line, rams until the wall, then sits stunned. */
  charge: {
    warn: sec(0.9), lock: sec(0.4), speed: perSec(950), wallMargin: 95, stun: sec(1.6),
    stunDamageScale: 2,
  },
  /** Your ghosts fly off to replay a piece of their rounds, then come back. */
  scatter: { travel: sec(0.75), hold: sec(4) },
  /** From the final boss on, a broken heart turns into you, some seconds ago. */
  shadow: { delay: sec(3), rise: sec(1), hp: (round: number) => round * 16, extraTicks: sec(15) },
} as const;

export type BossMove = 'turns' | 'rings' | 'charge' | 'crossfire' | 'scatter';

export const ULTIMATE = {
  /** Near misses and ghost kills each add one. */
  charge: 5,
  radius: 260,
  damage: 8,
  // A ghost's copy is smaller and warns first.
  ghostRadius: 160,
  ghostFuse: sec(0.75),
} as const;

export const SCORE = {
  bossSelf: 300,
  bossHeart: 2000,
  bossShadow: 3000,
  core: 100,
  ghost: 300,
  nearMiss: 20,
  multiplierPerRound: 0.5,
  keptOnDeath: 0.25,
} as const;

/** How far past a hit still counts as a near miss. */
export const NEAR_MISS_MARGIN = 30;

export const UPGRADE = {
  offers: 3,
  ricochet: { bounces: 1 },
  split: { spread: 26, damage: 1 }, // spread in aim steps, 1024 to a full turn
  // Ghost explosions wait for this fuse and show a warning circle first.
  blast: { radius: 100, damage: 4, ghostFuse: sec(0.45) },
  mines: { armTicks: sec(0.4), life: sec(5), trigger: 50, radius: 85, damage: 4, ghostFuse: sec(0.4) },
  // The rate must be a multiple of 1/8: those add up exactly in floating point.
  bulletTime: { rate: 0.375, ticks: sec(0.9), cooldown: sec(2.5) },
  orbital: { distance: 58, radius: 12, damage: 2, stepsPerTick: 14, rehitTicks: sec(0.35) },
  glass: { damageScale: 2, heartCost: 1 },
  longshot: { rangeScale: 1.6 },
  rapid: { cooldown: sec(0.1) },
  // Turning is in aim steps per tick. Ghost bullets only bend, so a sidestep still works.
  seeker: { turn: 9, sight: 260, ghostTurn: 2 },
} as const;
