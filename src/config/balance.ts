/** Every gameplay number lives here. Distances are arena pixels, times are ticks. */
export const TICK_RATE = 60;
const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

/** Bump whenever a change here or in sim/ would make old run logs replay differently. */
export const RULES_VERSION = 16;

export const ARENA = { w: 1280, h: 720 } as const;

export const ROUND = {
  ticks: sec(25),
  /** In Classic every fifth round is a boss, and in Endless every fifth stretch. The final one ends all but Endless. */
  bossEvery: 5,
  final: 10,
  maxGhosts: 8, // after this the oldest ghost makes way
  /** Classic, rounds 1 to 9. Boss rounds have no quota, and modes.ts has the other modes. */
  quotas: [9, 12, 16, 21, 0, 30, 33, 37, 40],
  /** Taken off every quota, on every difficulty, after its own scaling. */
  quotaCut: 2,
  /** Added to every quota in Classic, on every difficulty, after its own scaling. */
  classicExtra: 3,
} as const;

/**
 * The first rounds of Classic, where there are few ghosts to fear: less time, and fewer cores to go
 * around. wait: until the next one, after a smashed one. ticks: how long each round lasts, and from
 * then on as long as any other.
 */
export const OPENING = { through: 4, onScreen: 3, wait: sec(1), ticks: [sec(18), sec(20)] } as const;

export const isBossRound = (round: number): boolean => round % ROUND.bossEvery === 0;

export const quotaFor = (round: number): number => ROUND.quotas[round - 1] ?? 0;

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
  /** Yours are this much wider, so that you need not aim to the pixel. */
  wider: 3,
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
  /** Past the final boss of the other modes, each round makes Endless bosses this much tougher. */
  lateHp: 0.25,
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
  /**
   * Your ghosts fly off to places from their rounds, stay there shooting one at a time, then come
   * back. The places are this far from you and from each other, if the recordings allow it.
   */
  scatter: {
    travel: sec(1), hold: sec(4), wait: sec(0.75), shotGap: 44,
    fromYou: 220, apart: 150, tries: 12, wallMargin: 50, sway: 22,
  },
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
  /** Every enemy goes for a fake you, which takes their bullets and then blows up. */
  decoy: { ticks: sec(4), radius: 20, blast: 170, damage: 6, safe: sec(0.4) },
  /** Everything but you stands still. */
  stop: { ticks: sec(3), safeAfter: sec(0.4) },
  /** The nearest enemy shoots at the others. Its shots are as strong as yours. */
  betrayal: { ticks: sec(5), every: 9, range: 480, near: 170, speed: perSec(190), safe: sec(0.4) },
} as const;

/** Close dodges in a row. Every few of them make all points worth more, until you lose a heart. */
export const STREAK = { every: 3, bonus: 0.1, most: 1 } as const;

/** Endless has no clock. Instead, whoever takes their time faces ever more. */
export const PRESSURE = {
  /** Without a new upgrade for this long, the crowd grows by one and gets a step tougher. */
  every: sec(25),
  /** A boss leaves you alone with that for a while. Then its bullets get faster and faster. */
  boss: { after: sec(50), every: sec(10), faster: 0.1, most: 1 },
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

/** Lists hold one value per level. */
export const UPGRADE = {
  offers: 3,
  /** How much stronger or weaker your first pick makes certain others. */
  originPower: 0.25,
  ricochet: { bounces: [1, 2, 2], gain: [0, 0, 0.5], rangeAfter: 0.5 },
  // Spread is in aim steps, 1024 to a full turn. The beam is for a Long shot origin.
  // pellets: how many a Shotgun gains for each bullet that others gain.
  split: { bullets: [3, 4, 5], damageScale: 0.5, spread: 26, beamSpread: 6, pellets: 1.5 },
  // Ghost explosions wait for this fuse and show a warning circle first.
  blast: { radius: [100, 135, 135], damage: 4, ghostFuse: sec(0.45) },
  piercer: { bonus: [0, 0.5, 0.5], gain: [0, 0, 0.25], minDamageShare: 0.25 },
  mines: {
    perDash: [1, 2, 2], armTicks: sec(0.4), life: sec(5), trigger: 50, radius: 85, damage: 4,
    ghostFuse: sec(0.4), pullRadius: 170, pull: 0.9, pullYou: 0.25,
  },
  // The rate must be a multiple of 1/8: those add up exactly in floating point.
  bulletTime: { rate: 0.375, ticks: [sec(0.9), sec(1.4), sec(1.4)], cooldown: sec(2.5), ownSpeed: [0.8, 0.8, 1] },
  orbital: { blades: [1, 2, 2], distance: 58, radius: 12, damage: 2, stepsPerTick: 14, rehitTicks: sec(0.35) },
  glass: { bonus: [1, 2, 2], heartCost: 1, hasteTicks: sec(2), hasteSpeed: 1.3 },
  longshot: { bonus: [0.6, 1, 1], farGain: [0, 0, 0.5], farFrom: 300 },
  rapid: { bonus: [1 / 3, 0.6, 0.6], hotBonus: [0, 0, 0.5], hotTicks: sec(1.5) },
  // Turning is in aim steps per tick. Ghost bullets only bend, so a sidestep still works.
  seeker: { turn: [2, 3, 3], ghostTurn: [1, 2, 2], sight: 160 },
  tail: { rear: [1, 1.5, 1.5], side: [0, 0, 1] },
  shield: { push: 20, pushRadius: 240, pushYou: 16, rechargeTicks: sec(8) },
  heavy: {
    bonus: [1, 1, 1], radius: [12, 16, 16], hostileRadius: [8, 10, 10],
    kick: 3, sway: 110, swayKept: 0.88, knock: 8,
  },
} as const;

/** How a push wears off. Pushed ghosts drift back to their recorded path. */
export const PUSH = { slows: 0.2, returns: 0.05, max: 120 } as const;

export const COMBO = {
  pinball: { spread: 40 },
  lastStand: { ticks: sec(3), damageScale: 3, hostileRadiusScale: 1.7 },
  /** Mines go off this many ticks apart, each bigger than the last by this much. */
  chain: { gap: 6, growth: 0.25, most: 4 },
  railgun: { every: 5, damageScale: 3, radius: 10, hostileRadius: 7, ghostFuse: sec(0.7), ghostCooldown: sec(2.5) },
  storm: { every: sec(3), bullets: 16, ghostBullets: 10, ghostFuse: sec(0.7) },
  buzzsaw: { perBlade: 2, least: 4, damage: 4, range: 460, ghostFuse: sec(0.4), backAfter: sec(0.8) },
  timeBomb: { speed: 3.2, ghostSpeed: 1.8, ghostArmTicks: sec(0.8) },
} as const;

/** In Classic, breaking a ghost of this round's boss puts you where it was. */
export const SWAP = { round: ROUND.final, invulnTicks: sec(1) } as const;
