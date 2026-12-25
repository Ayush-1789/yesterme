import {
  ARENA, BOSS, BULLET, CORE, GHOST, NEAR_MISS_MARGIN, PLAYER, ROUND, SCORE, ULTIMATE, UPGRADE,
  isBossRound, type BossMove,
} from '../config/balance';
import { DIFFICULTIES, bossTicksOn, quotaOn, type Difficulty, type DifficultyId } from '../config/difficulty';
import { UPGRADES, type UpgradeId } from '../config/upgrades';
import {
  TRACK_DASHING, TRACK_DASH_END, TRACK_DASH_START, TRACK_FIRED, TRACK_ULTIMATE, createTrack, type Track,
} from '../replay/track';
import { BTN, commandAim } from './command';
import {
  AIM_STEPS, Rng, aimAlong, clamp, cosAim, dist2, sinAim, streamSeed, touching, turnAim,
} from './math';

export interface Player {
  x: number;
  y: number;
  aim: number;
  hearts: number;
  fireCooldown: number;
  dashTicks: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
  invuln: number;
  /** Your Shield upgrade still has its block for this round. */
  guard: boolean;
  upgrades: UpgradeId[];
}

/**
 * A ghost replays its track around the arena. In boss rounds the same recordings
 * become selves that circle a shared heart instead.
 */
export interface Ghost {
  role: 'ghost' | 'self' | 'heart' | 'shadow';
  /** Round it was recorded in. 0 for the heart and -1 for the shadow. */
  round: number;
  upgrades: readonly UpgradeId[];
  track: Track | null;
  radius: number;
  maxHp: number;
  /** Blocks all damage. The heart is shielded until every self is broken. */
  shielded: boolean;
  /** From the Shield upgrade: the next hit does nothing but use this up. */
  guard: boolean;
  /** Passing through on its way somewhere: touching it is harmless. */
  flying: boolean;
  x: number;
  y: number;
  aim: number;
  dashing: boolean;
  hp: number;
  alive: boolean;
  /** Tick from which your blade can cut this again. */
  bladeReady: number;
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
  bounces: number;
  /** Piercing bullets remember their targets, so each is hit once. Null: does not pierce. */
  pierced: (Ghost | Core)[] | null;
  seeks: boolean;
  /** Hostile bullets only: closed in on you, then passed without hitting. */
  nearMiss: 'none' | 'closing' | 'counted';
}

export interface Core {
  x: number;
  y: number;
  hp: number;
  bornTick: number;
  bladeReady: number;
}

/** A mine, or a delayed explosion: a blast dash or a ghost's ultimate. */
export interface Bomb {
  kind: 'mine' | 'blast' | 'ultimate';
  x: number;
  y: number;
  /** Round of the ghost that left it, or 0 for yours. */
  owner: number;
  age: number;
  /** Ticks until it explodes, or null while a mine waits to be triggered. */
  fuse: number | null;
}

export interface Boss {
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
  /** Where in their recordings the selves pick up during a scatter. */
  scatterFrom: number;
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
  how: 'bullet' | 'touch' | 'blade' | 'time' | Bomb['kind'];
  owner: number;
}

/** Totals for the end screen. Nothing in the rules depends on them. */
export interface Stats {
  cores: number;
  ghosts: number;
  nearMisses: number;
  bosses: number;
  /** Points earned in each round so far. */
  roundScores: number[];
}

/** roundOver waits for nextRound() or bank(). The last two end the run. */
export type Status = 'playing' | 'roundOver' | 'dead' | 'banked';

/** Things that happened during the last step, for effects and sound. */
export type GameEvent =
  | { type: 'shot'; x: number; y: number; aim: number; hostile: boolean }
  | { type: 'explosion'; x: number; y: number; radius: number; hostile: boolean }
  /** For shieldBroken, round 0 is you. */
  | { type: 'ghostHit' | 'ghostKilled' | 'shieldBroken'; x: number; y: number; round: number }
  | {
      type: 'dash' | 'bounce' | 'mineDropped' | 'mineTriggered' | 'coreHit' | 'coreSmashed'
        | 'playerHit' | 'nearMiss' | 'blocked' | 'ultimate' | 'bossExposed' | 'bossKilled'
        | 'bossRam' | 'bossStunned' | 'shadowRises';
      x: number;
      y: number;
    }
  | { type: 'bossMove'; move: BossMove; x: number; y: number }
  | { type: 'bulletTime' | 'ultimateReady' | 'quotaMet' | 'quotaMissed' };

const DIAGONAL = 0.7071067811865476;

const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.5], [0.12, 0.18], [0.88, 0.82], [0.88, 0.18], [0.12, 0.82],
  [0.5, 0.14], [0.5, 0.86], [0.1, 0.5], [0.9, 0.5],
];

/** Purposes for streamSeed. */
const STREAM = { round: 1, offers: 2 } as const;

const BOMB_SPEC = {
  mine: UPGRADE.mines,
  blast: UPGRADE.blast,
  ultimate: { radius: ULTIMATE.ghostRadius, damage: 0 }, // yours acts at once, not as a bomb
} as const;

/** Blade direction, in aim steps, after this many ticks of its owner's time. */
export const bladeAngle = (time: number): number =>
  Math.floor(time * UPGRADE.orbital.stepsPerTick) & (AIM_STEPS - 1);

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
  readonly stats: Stats = { cores: 0, ghosts: 0, nearMisses: 0, bosses: 0, roundScores: [] };
  /** Upgrades to choose from while roundOver. Empty if the quota was missed. */
  offers: UpgradeId[] = [];
  player: Player;
  ghosts: Ghost[] = [];
  bullets: Bullet[] = [];
  bombs: Bomb[] = [];
  cores: Core[] = [];
  events: GameEvent[] = [];
  /** Finished rounds, oldest first. */
  tracks: Track[] = [];
  slowTicks = 0;
  slowCooldown = 0;
  protected lastTrackTick = -1;
  /** Your round so far. Becomes a ghost, or in a boss round feeds the shadow. */
  protected recording!: Track;
  private unleashing = false;
  readonly difficulty: Difficulty;

  constructor(readonly seed: number, difficulty: DifficultyId = 'medium') {
    this.difficulty = DIFFICULTIES[difficulty];
    this.player = {
      x: 0, y: 0, aim: 0, hearts: PLAYER.hearts, fireCooldown: 0,
      dashTicks: 0, dashCooldown: 0, dashX: 0, dashY: 0, invuln: 0, guard: false, upgrades: [],
    };
    this.beginRound();
  }

  get quota(): number {
    return quotaOn(this.difficulty, this.round);
  }

  get roundTicks(): number {
    return this.boss
      ? bossTicksOn(this.difficulty, this.tracks.length) + this.boss.extraTicks
      : ROUND.ticks;
  }

  /** Your own path in the current round, valid up to tick. */
  get path(): Readonly<Track> {
    return this.recording;
  }

  get multiplier(): number {
    return 1 + (this.round - 1) * SCORE.multiplierPerRound;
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
      this.player.upgrades.push(pick);
      if (pick === 'glass') this.player.hearts -= UPGRADE.glass.heartCost;
    }
    this.round++;
    this.beginRound();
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
    if (this.slowCooldown > 0) this.slowCooldown--;
    this.rate = this.slowTicks > 0 ? UPGRADE.bulletTime.rate : 1;
    if (this.slowTicks > 0) this.slowTicks--;

    if (this.boss?.defeated) {
      // Nothing can take the win away during the outro.
      this.player.invuln = Math.max(this.player.invuln, 2);
      this.bullets = this.bullets.filter((b) => !b.hostile);
      this.bombs = this.bombs.filter((b) => b.owner === 0);
      this.boss.outro--;
    }

    this.stepPlayer(cmd);
    if (this.boss) this.stepBoss(this.boss);
    else this.stepGhosts();
    this.stepBombs();
    this.stepBullets();
    this.stepBlades();
    this.checkContact();
    if (this.player.hearts <= 0) {
      this.status = 'dead';
      return;
    }
    this.tick++;
    const outroOver = this.boss?.defeated && this.boss.outro <= 0;
    if (outroOver || this.tick >= this.roundTicks) this.endRound();
  }

  private beginRound(): void {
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
    this.events = [];
    if (isBossRound(this.round)) {
      const longest = bossTicksOn(this.difficulty, this.tracks.length) + BOSS.shadow.extraTicks;
      this.recording = createTrack(this.round, longest, this.player.upgrades);
      this.formBoss();
    } else {
      this.recording = createTrack(this.round, ROUND.ticks, this.player.upgrades);
      this.boss = null;
      this.ghosts = this.tracks.map((t) => this.createGhost('ghost', t, GHOST.radius, GHOST.hp));
    }

    const p = this.player;
    [p.x, p.y] = this.safestSpawn();
    p.fireCooldown = 0;
    p.dashTicks = 0;
    p.dashCooldown = 0;
    p.invuln = PLAYER.startInvulnTicks;
    p.guard = p.upgrades.includes('shield');

    this.cores = [];
    if (!this.boss) for (let i = 0; i < CORE.onScreen; i++) this.spawnCore();
  }

  protected createGhost(role: Ghost['role'], track: Track | null, radius: number, hp: number): Ghost {
    return {
      role,
      round: track?.round ?? 0,
      upgrades: track?.upgrades ?? [],
      track,
      radius,
      maxHp: hp,
      shielded: false,
      guard: track?.upgrades.includes('shield') ?? false,
      flying: false,
      x: track?.x[0] ?? 0,
      y: track?.y[0] ?? 0,
      aim: track?.aim[0] ?? 0,
      dashing: false,
      hp,
      alive: true,
      bladeReady: 0,
    };
  }

  private formBoss(): void {
    const heart = this.createGhost('heart', null, BOSS.heartRadius, BOSS.heartHp(this.round));
    heart.x = ARENA.w / 2;
    heart.y = ARENA.h / 2;
    heart.shielded = true;
    const selves = this.tracks.map((t) =>
      this.createGhost('self', t, GHOST.radius, BOSS.selfHp(this.round)),
    );
    this.ghosts = [...selves, heart];
    this.boss = {
      heart, selves, shadow: null,
      move: BOSS.shieldedMoves[0], moveCount: 0, moveStart: 0,
      orbit: 0, chargeAim: 0, stunnedAt: -1, scatterFrom: 0,
      active: null, turnEnds: 0, lastShot: 0, lastTurn: -1, exposedAt: -1,
      shadowTime: 0, shadowSeen: -1, extraTicks: 0, defeated: false, outro: BOSS.outroTicks,
    };
    this.placeSelves(this.boss);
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
    if (!this.boss) {
      this.tracks.push(this.recording);
      if (this.tracks.length > this.difficulty.maxGhosts) this.tracks.shift();
    }
    const met = this.boss ? this.boss.defeated : this.progress >= this.quota;
    this.met = met;
    if (!met) {
      this.player.hearts--;
      this.lastHurt = { how: 'time', owner: 0 };
      this.events.push({ type: 'quotaMissed' });
    }
    if (this.player.hearts <= 0) {
      this.status = 'dead';
      return;
    }
    this.status = 'roundOver';
    if (!met) return;
    if (this.boss) {
      this.mustErase = this.tracks.length > 0;
      this.player.hearts = Math.min(PLAYER.hearts, this.player.hearts + 1);
      if (this.round === ROUND.final) this.won = true;
    }
    this.offers = this.drawOffers();
  }

  /**
   * Shuffles every upgrade first and drops what you cannot take after. Two players on
   * the same seed are then offered the same things, unless they already own one.
   */
  private drawOffers(): UpgradeId[] {
    const p = this.player;
    const rng = new Rng(streamSeed(this.seed, this.round, STREAM.offers));
    const pool = UPGRADES.map((u) => u.id);
    const shuffled: UpgradeId[] = [];
    while (pool.length > 0) shuffled.push(...pool.splice(Math.floor(rng.next() * pool.length), 1));
    return shuffled
      .filter((id) => !p.upgrades.includes(id) && (id !== 'glass' || p.hearts > UPGRADE.glass.heartCost))
      .slice(0, UPGRADE.offers);
  }

  /** The spawn point whose nearest ghost is farthest away. */
  protected safestSpawn(): [number, number] {
    let best: [number, number] = [ARENA.w / 2, ARENA.h / 2];
    let bestDist = -1;
    for (const [fx, fy] of SPAWNS) {
      const x = fx * ARENA.w;
      const y = fy * ARENA.h;
      let nearest = ARENA.w * ARENA.w * 4;
      for (const g of this.ghosts) nearest = Math.min(nearest, dist2(x, y, g.x, g.y));
      if (nearest > bestDist) {
        bestDist = nearest;
        best = [x, y];
      }
    }
    return best;
  }

  protected spawnCore(): void {
    const m = CORE.wallMargin;
    let x = 0;
    let y = 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      x = this.rng.range(m, ARENA.w - m);
      y = this.rng.range(m, ARENA.h - m);
      const farFromPlayer =
        dist2(x, y, this.player.x, this.player.y) >= CORE.minPlayerDist * CORE.minPlayerDist;
      const farFromCores = this.cores.every(
        (c) => dist2(x, y, c.x, c.y) >= CORE.minCoreDist * CORE.minCoreDist,
      );
      if (farFromPlayer && farFromCores) break;
    }
    this.cores.push({ x, y, hp: CORE.hp, bornTick: this.tick, bladeReady: 0 });
  }

  private stepPlayer(cmd: number): void {
    const p = this.player;
    p.aim = commandAim(cmd);
    if (p.fireCooldown > 0) p.fireCooldown--;
    if (p.dashCooldown > 0) p.dashCooldown--;
    if (p.invuln > 0) p.invuln--;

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
    if (dashing) {
      p.dashTicks--;
      p.x += p.dashX * PLAYER.dashSpeed;
      p.y += p.dashY * PLAYER.dashSpeed;
      p.invuln = Math.max(p.invuln, 1);
    } else {
      p.x += mx * PLAYER.speed;
      p.y += my * PLAYER.speed;
    }
    p.x = clamp(p.x, PLAYER.radius, ARENA.w - PLAYER.radius);
    p.y = clamp(p.y, PLAYER.radius, ARENA.h - PLAYER.radius);

    const fired = (cmd & BTN.fire) !== 0 && p.fireCooldown === 0;
    if (fired) {
      p.fireCooldown = p.upgrades.includes('rapid') ? UPGRADE.rapid.cooldown : BULLET.cooldown;
    }

    const ultimate = (cmd & BTN.ultimate) !== 0 && this.charge >= ULTIMATE.charge;
    const flags =
      (ultimate ? TRACK_ULTIMATE : 0) |
      (fired ? TRACK_FIRED : 0) |
      (dashing ? TRACK_DASHING : 0) |
      (dashStarts ? TRACK_DASH_START : 0) |
      (dashing && p.dashTicks === 0 ? TRACK_DASH_END : 0);
    this.act(flags, p.x, p.y, p.aim, p.upgrades, 0);

    const t = this.recording;
    t.x[this.tick] = p.x;
    t.y[this.tick] = p.y;
    t.aim[this.tick] = p.aim;
    t.flags[this.tick] = flags;
  }

  private stepGhosts(): void {
    const now = Math.floor(this.ghostTime);
    const part = this.ghostTime - now;
    const next = Math.min(now + 1, ROUND.ticks - 1);
    // In bullet time several steps can land on one recorded tick: act on it once.
    const fresh = now !== this.lastTrackTick;
    for (const g of this.ghosts) {
      const t = g.track;
      if (!g.alive || !t) continue;
      const flags = t.flags[now]!;
      g.x = t.x[now]! + (t.x[next]! - t.x[now]!) * part;
      g.y = t.y[now]! + (t.y[next]! - t.y[now]!) * part;
      g.aim = t.aim[now]!;
      g.dashing = (flags & TRACK_DASHING) !== 0;
      if (fresh) this.act(flags, g.x, g.y, g.aim, t.upgrades, t.round);
    }
    this.lastTrackTick = now;
    this.ghostTime += this.rate;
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
    if (boss.move === 'scatter') {
      boss.scatterFrom = Math.floor(this.rng.next() * (ROUND.ticks - BOSS.scatter.hold));
    }
    if (boss.move === 'charge') boss.chargeAim = this.aimAtPlayer(boss.heart);
    this.events.push({ type: 'bossMove', move: boss.move, x: boss.heart.x, y: boss.heart.y });
  }

  private aimAtPlayer(from: { x: number; y: number }): number {
    return aimAlong(this.player.x - from.x, this.player.y - from.y);
  }

  private glide(g: Ghost, goalX: number, goalY: number, perTick: number): void {
    const m = BOSS.wallMargin;
    const x = clamp(goalX, m, ARENA.w - m);
    const y = clamp(goalY, m, ARENA.h - m);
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
    if (!boss.active?.alive || now >= boss.turnEnds) {
      // Carries on from whoever went last, so everyone gets a turn across moves.
      for (let i = 1; i <= boss.selves.length; i++) {
        const next = boss.selves[(boss.lastTurn + i) % boss.selves.length]!;
        if (!next.alive) continue;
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
    this.act(what, g.x, g.y, g.aim, g.upgrades, g.round);
  }

  /** The bare heart hunts you, throwing rings and single aimed shots. */
  private moveRings(boss: Boss, since: number, fresh: boolean): boolean {
    const { heart } = boss;
    this.glide(heart, this.player.x, this.player.y, BOSS.exposedSpeed);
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
        this.shoot(heart.x, heart.y, this.aimAtPlayer(heart), [], true, heart.round);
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
      const alive = boss.selves.filter((g) => g.alive);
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
    if (since === warn) this.events.push({ type: 'bossRam', x: heart.x, y: heart.y });
    const x = heart.x + cosAim(boss.chargeAim) * speed * this.rate;
    const y = heart.y + sinAim(boss.chargeAim) * speed * this.rate;
    heart.x = clamp(x, m, ARENA.w - m);
    heart.y = clamp(y, m, ARENA.h - m);
    this.placeSelves(boss);
    if (heart.x !== x || heart.y !== y) {
      boss.stunnedAt = now;
      this.events.push({ type: 'bossStunned', x: heart.x, y: heart.y });
    }
    return false;
  }

  /** The formation breaks: every self replays a stretch of its own round, exactly as recorded. */
  private moveScatter(boss: Boss, since: number, fresh: boolean): boolean {
    const { travel, hold } = BOSS.scatter;
    const part = this.ghostTime - Math.floor(this.ghostTime);
    boss.selves.forEach((g, i) => {
      const t = g.track;
      if (!g.alive || !t) return;
      const at = boss.scatterFrom + clamp(since - travel, 0, hold - 1);
      const replaying = since >= travel && since < travel + hold;
      g.flying = !replaying;
      if (replaying) {
        const next = Math.min(at + 1, boss.scatterFrom + hold - 1);
        const flags = t.flags[at]!;
        g.x = t.x[at]! + (t.x[next]! - t.x[at]!) * part;
        g.y = t.y[at]! + (t.y[next]! - t.y[at]!) * part;
        g.aim = t.aim[at]!;
        g.dashing = (flags & TRACK_DASHING) !== 0;
        if (fresh) this.act(flags, g.x, g.y, g.aim, g.upgrades, g.round);
        return;
      }
      // Out: 0 to 1. Back: 1 to 0.
      const away = since < travel
        ? (since + part) / travel
        : 1 - (since + part - travel - hold) / travel;
      const a = this.orbitAim(boss, i);
      const homeX = boss.heart.x + cosAim(a) * BOSS.orbit;
      const homeY = boss.heart.y + sinAim(a) * BOSS.orbit;
      g.x = homeX + (t.x[at]! - homeX) * away;
      g.y = homeY + (t.y[at]! - homeY) * away;
      g.dashing = false;
    });
    return since >= travel * 2 + hold - 1;
  }

  /** The broken heart becomes you: it retraces this fight a few seconds behind you. */
  private raiseShadow(boss: Boss): void {
    const { heart } = boss;
    const shadow = this.createGhost('shadow', null, PLAYER.radius, BOSS.shadow.hp(this.round));
    shadow.round = -1;
    shadow.upgrades = [...this.player.upgrades];
    shadow.guard = shadow.upgrades.includes('shield');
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
    const x = t.x[at]! + (t.x[at + 1]! - t.x[at]!) * part;
    const y = t.y[at]! + (t.y[at + 1]! - t.y[at]!) * part;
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
  private act(
    flags: number, x: number, y: number, aim: number,
    upgrades: readonly UpgradeId[], owner: number,
  ): void {
    if (flags & TRACK_FIRED) this.shoot(x, y, aim, upgrades, owner !== 0, owner);
    if (flags & TRACK_DASH_START && upgrades.includes('mines')) {
      this.bombs.push({ kind: 'mine', x, y, owner, age: 0, fuse: null });
      this.events.push({ type: 'mineDropped', x, y });
    }
    if (flags & TRACK_DASH_END && upgrades.includes('blast')) {
      const fuse = owner === 0 ? 0 : UPGRADE.blast.ghostFuse;
      this.bombs.push({ kind: 'blast', x, y, owner, age: 0, fuse });
    }
    if (flags & TRACK_ULTIMATE) {
      if (owner === 0) this.unleash(x, y);
      else this.bombs.push({ kind: 'ultimate', x, y, owner, age: 0, fuse: ULTIMATE.ghostFuse });
    }
  }

  /** Your ultimate: wipes out everything thrown at you and hits all that is near. */
  private unleash(x: number, y: number): void {
    this.charge = 0;
    this.events.push({ type: 'ultimate', x, y });
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.bombs = this.bombs.filter((b) => b.owner === 0);
    this.unleashing = true; // its own kills must not refill it
    this.damageAround(x, y, ULTIMATE.radius, ULTIMATE.damage);
    this.unleashing = false;
  }

  private damageAround(x: number, y: number, radius: number, damage: number): void {
    for (const g of this.ghosts) {
      if (this.canHurt(g) && touching(x, y, radius, g.x, g.y, g.radius)) this.damageGhost(g, damage);
    }
    for (const c of [...this.cores]) {
      if (touching(x, y, radius, c.x, c.y, CORE.radius)) this.damageCore(c, damage);
    }
  }

  /** Ghosts keep the dash invincibility they had when you were flying them. */
  private canHurt(g: Ghost): boolean {
    return g.alive && !g.dashing && !g.shielded;
  }

  protected addBullet(
    x: number, y: number, aim: number,
    o: {
      hostile: boolean; owner: number; range?: number; damage?: number; bounces?: number;
      pierces?: boolean; seeks?: boolean;
    },
  ): void {
    const speed = BULLET.speed * (o.hostile ? this.difficulty.bulletSpeedScale : 1);
    const dx = cosAim(aim);
    const dy = sinAim(aim);
    this.bullets.push({
      x: x + dx * BULLET.muzzle,
      y: y + dy * BULLET.muzzle,
      vx: dx * speed,
      vy: dy * speed,
      aim,
      ticksLeft: Math.round((o.range ?? BULLET.range) / speed),
      hostile: o.hostile,
      owner: o.owner,
      damage: o.damage ?? BULLET.damage,
      bounces: o.bounces ?? 0,
      pierced: o.pierces ? [] : null,
      seeks: o.seeks ?? false,
      nearMiss: 'none',
    });
  }

  private shoot(
    x: number, y: number, aim: number, upgrades: readonly UpgradeId[], hostile: boolean,
    owner: number,
  ): void {
    const split = upgrades.includes('split');
    const spread = UPGRADE.split.spread;
    const damage =
      (split ? UPGRADE.split.damage : BULLET.damage) *
      (upgrades.includes('glass') ? UPGRADE.glass.damageScale : 1);
    const offsets = split ? [-spread, 0, spread] : [0];
    if (upgrades.includes('tail')) offsets.push(AIM_STEPS / 2);
    for (const offset of offsets) {
      this.addBullet(x, y, (aim + offset) & (AIM_STEPS - 1), {
        hostile,
        owner,
        damage,
        bounces: upgrades.includes('ricochet') ? UPGRADE.ricochet.bounces : 0,
        pierces: upgrades.includes('piercer'),
        seeks: upgrades.includes('seeker'),
        range: BULLET.range * (upgrades.includes('longshot') ? UPGRADE.longshot.rangeScale : 1),
      });
    }
    this.events.push({
      type: 'shot',
      x: x + cosAim(aim) * BULLET.muzzle,
      y: y + sinAim(aim) * BULLET.muzzle,
      aim,
      hostile,
    });
  }

  private stepBombs(): void {
    const waiting: Bomb[] = [];
    const exploding: Bomb[] = [];
    for (const b of this.bombs) {
      const hostile = b.owner !== 0;
      const rate = hostile ? this.rate : 1;
      b.age += rate;
      if (b.fuse !== null) b.fuse -= rate;
      else if (b.age >= UPGRADE.mines.life) continue;
      else if (b.age >= UPGRADE.mines.armTicks && this.mineTriggered(b)) {
        b.fuse = hostile ? UPGRADE.mines.ghostFuse : 0;
        if (hostile) this.events.push({ type: 'mineTriggered', x: b.x, y: b.y });
      }
      (b.fuse !== null && b.fuse <= 0 ? exploding : waiting).push(b);
    }
    this.bombs = waiting;
    for (const b of exploding) this.explode(b);
  }

  private mineTriggered(b: Bomb): boolean {
    const near = (o: { x: number; y: number }, radius: number) =>
      touching(b.x, b.y, UPGRADE.mines.trigger, o.x, o.y, radius);
    if (b.owner !== 0) return near(this.player, 0);
    return (
      this.cores.some((c) => near(c, 0)) ||
      this.ghosts.some((g) => this.canHurt(g) && near(g, 0))
    );
  }

  private explode(b: Bomb): void {
    const { radius, damage } = BOMB_SPEC[b.kind];
    const hostile = b.owner !== 0;
    this.events.push({ type: 'explosion', x: b.x, y: b.y, radius, hostile });
    if (hostile) {
      const p = this.player;
      if (p.invuln === 0 && touching(b.x, b.y, radius, p.x, p.y, PLAYER.radius)) {
        this.hurtPlayer(b.kind, b.owner);
      }
      return;
    }
    this.damageAround(b.x, b.y, radius, damage);
  }

  private stepBullets(): void {
    const kept: Bullet[] = [];
    for (const b of this.bullets) {
      const rate = b.hostile ? this.rate : 1;
      if (b.seeks) this.steer(b);
      b.x += b.vx * rate;
      b.y += b.vy * rate;
      b.ticksLeft -= rate;
      if (b.ticksLeft < 0) continue;
      const inside = b.x > 0 && b.y > 0 && b.x < ARENA.w && b.y < ARENA.h;
      if (!inside) {
        if (b.bounces === 0) continue;
        this.bounce(b);
      }
      if (b.hostile ? this.hitsPlayer(b) : this.hitsTarget(b)) continue;
      kept.push(b);
    }
    this.bullets = kept;
  }

  /** Turns a bullet towards what it is after, but only if that is still ahead of it. */
  private steer(b: Bullet): void {
    const { turn, ghostTurn, sight } = UPGRADE.seeker;
    const ahead = (o: { x: number; y: number }) => (o.x - b.x) * b.vx + (o.y - b.y) * b.vy > 0;
    let goal: { x: number; y: number } | null = null;
    if (b.hostile) goal = ahead(this.player) ? this.player : null;
    else {
      let nearest = sight * sight;
      const consider = (o: Ghost | Core) => {
        const d = dist2(b.x, b.y, o.x, o.y);
        if (d >= nearest || !ahead(o) || b.pierced?.includes(o)) return;
        nearest = d;
        goal = o;
      };
      for (const g of this.ghosts) if (this.canHurt(g)) consider(g);
      this.cores.forEach(consider);
    }
    if (!goal) return;
    const step = b.hostile ? Math.floor(ghostTurn * this.rate) : turn;
    b.aim = turnAim(b.aim, aimAlong(goal.x - b.x, goal.y - b.y), step);
    const speed = BULLET.speed * (b.hostile ? this.difficulty.bulletSpeedScale : 1);
    b.vx = cosAim(b.aim) * speed;
    b.vy = sinAim(b.aim) * speed;
  }

  private bounce(b: Bullet): void {
    b.bounces--;
    if (b.x <= 0 || b.x >= ARENA.w) {
      b.x = b.x <= 0 ? -b.x : 2 * ARENA.w - b.x;
      b.vx = -b.vx;
      b.aim = (AIM_STEPS / 2 - b.aim) & (AIM_STEPS - 1);
    }
    if (b.y <= 0 || b.y >= ARENA.h) {
      b.y = b.y <= 0 ? -b.y : 2 * ARENA.h - b.y;
      b.vy = -b.vy;
      b.aim = -b.aim & (AIM_STEPS - 1);
    }
    // Enough range left for the bounce to matter.
    const speed = BULLET.speed * (b.hostile ? this.difficulty.bulletSpeedScale : 1);
    b.ticksLeft = Math.max(b.ticksLeft, Math.round(BULLET.range / speed / 2));
    this.events.push({ type: 'bounce', x: b.x, y: b.y });
  }

  private hitsPlayer(b: Bullet): boolean {
    const p = this.player;
    if (p.invuln > 0) {
      b.nearMiss = b.nearMiss === 'closing' ? 'none' : b.nearMiss; // no risk, no reward
      return false;
    }
    if (touching(b.x, b.y, BULLET.radius, p.x, p.y, PLAYER.radius)) {
      this.hurtPlayer('bullet', b.owner);
      return true;
    }
    if (b.nearMiss !== 'counted') {
      const close = touching(b.x, b.y, BULLET.radius + NEAR_MISS_MARGIN, p.x, p.y, PLAYER.radius);
      const leaving = (b.x - p.x) * b.vx + (b.y - p.y) * b.vy > 0;
      if (close && !leaving) b.nearMiss = 'closing';
      else if (leaving && b.nearMiss === 'closing') {
        b.nearMiss = 'counted';
        this.onNearMiss(b);
      }
    }
    return false;
  }

  private onNearMiss(b: Bullet): void {
    this.stats.nearMisses++;
    this.addScore(SCORE.nearMiss);
    this.events.push({ type: 'nearMiss', x: b.x, y: b.y });
    this.addCharge();
    if (this.slowCooldown === 0 && this.player.upgrades.includes('bulletTime')) {
      this.slowTicks = UPGRADE.bulletTime.ticks;
      this.slowCooldown = UPGRADE.bulletTime.cooldown;
      this.events.push({ type: 'bulletTime' });
    }
  }

  /** True if the bullet is used up. */
  private hitsTarget(b: Bullet): boolean {
    for (const g of this.ghosts) {
      if (!g.alive || g.dashing || b.pierced?.includes(g)) continue;
      if (!touching(b.x, b.y, BULLET.radius, g.x, g.y, g.radius)) continue;
      if (g.shielded) {
        this.events.push({ type: 'blocked', x: b.x, y: b.y });
        return true;
      }
      this.damageGhost(g, b.damage);
      if (!b.pierced) return true;
      b.pierced.push(g);
    }
    for (const c of [...this.cores]) {
      if (b.pierced?.includes(c)) continue;
      if (!touching(b.x, b.y, BULLET.radius, c.x, c.y, CORE.radius)) continue;
      this.damageCore(c, b.damage);
      if (!b.pierced) return true;
      b.pierced.push(c);
    }
    return false;
  }

  private stepBlades(): void {
    const { distance, radius, damage, rehitTicks } = UPGRADE.orbital;
    const p = this.player;
    if (p.upgrades.includes('orbital')) {
      const a = bladeAngle(this.tick);
      const x = p.x + cosAim(a) * distance;
      const y = p.y + sinAim(a) * distance;
      for (const g of this.ghosts) {
        if (!this.canHurt(g) || this.tick < g.bladeReady) continue;
        if (!touching(x, y, radius, g.x, g.y, g.radius)) continue;
        g.bladeReady = this.tick + rehitTicks;
        this.damageGhost(g, damage);
      }
      for (const c of [...this.cores]) {
        if (this.tick < c.bladeReady || !touching(x, y, radius, c.x, c.y, CORE.radius)) continue;
        c.bladeReady = this.tick + rehitTicks;
        this.damageCore(c, damage);
      }
    }
    // ghostTime has already moved on this step, so step back to where ghosts are drawn.
    const a = bladeAngle(this.ghostTime - this.rate);
    for (const g of this.ghosts) {
      if (p.invuln > 0) return;
      if (!g.alive || g.flying || !g.upgrades.includes('orbital')) continue;
      const x = g.x + cosAim(a) * distance;
      const y = g.y + sinAim(a) * distance;
      if (touching(x, y, radius, p.x, p.y, PLAYER.radius)) this.hurtPlayer('blade', g.round);
    }
  }

  private checkContact(): void {
    const p = this.player;
    for (const g of this.ghosts) {
      if (p.invuln > 0) return;
      if (g.alive && !g.flying && touching(p.x, p.y, PLAYER.radius, g.x, g.y, g.radius)) {
        this.hurtPlayer('touch', g.round);
      }
    }
  }

  private hurtPlayer(how: Hurt['how'], owner: number): void {
    const p = this.player;
    p.invuln = PLAYER.hurtInvulnTicks;
    if (p.guard) {
      p.guard = false;
      this.events.push({ type: 'shieldBroken', x: p.x, y: p.y, round: 0 });
      return;
    }
    this.lastHurt = { how, owner };
    p.hearts--;
    this.events.push({ type: 'playerHit', x: p.x, y: p.y });
  }

  private damageGhost(g: Ghost, damage: number): void {
    if (g.guard) {
      g.guard = false;
      this.events.push({ type: 'shieldBroken', x: g.x, y: g.y, round: g.round });
      return;
    }
    g.hp -= damage * (this.bossStunned ? BOSS.charge.stunDamageScale : 1);
    const { x, y, round } = g;
    if (g.hp > 0) {
      this.events.push({ type: 'ghostHit', x, y, round });
      return;
    }
    g.alive = false;
    this.bombs = this.bombs.filter((b) => b.owner !== round); // its mines go with it
    const { boss } = this;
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
    this.events.push({ type: 'ghostKilled', x, y, round });
    this.stats.ghosts++;
    this.addCharge();
    if (g.role === 'ghost') {
      this.addScore(SCORE.ghost);
      this.addProgress(GHOST.coreValue);
      return;
    }
    this.addScore(SCORE.bossSelf);
    if (!boss || boss.selves.some((o) => o.alive)) return;
    boss.heart.shielded = false;
    boss.exposedAt = Math.floor(this.ghostTime);
    this.events.push({ type: 'bossExposed', x: boss.heart.x, y: boss.heart.y });
    this.startMove(boss, boss.exposedAt, 0);
  }

  private damageCore(c: Core, damage: number): void {
    c.hp -= damage;
    if (c.hp > 0) {
      this.events.push({ type: 'coreHit', x: c.x, y: c.y });
      return;
    }
    this.cores.splice(this.cores.indexOf(c), 1);
    this.events.push({ type: 'coreSmashed', x: c.x, y: c.y });
    this.stats.cores++;
    this.addScore(SCORE.core);
    this.addProgress(1);
    this.spawnCore();
  }

  private addCharge(): void {
    if (this.unleashing || this.charge >= ULTIMATE.charge) return;
    this.charge++;
    if (this.charge === ULTIMATE.charge) this.events.push({ type: 'ultimateReady' });
  }

  private addScore(points: number): void {
    const earned = Math.round(points * this.multiplier * this.difficulty.scoreScale);
    this.score += earned;
    this.stats.roundScores[this.round - 1] = (this.stats.roundScores[this.round - 1] ?? 0) + earned;
  }

  private addProgress(amount: number): void {
    const before = this.progress;
    this.progress += amount;
    if (before < this.quota && this.progress >= this.quota) this.events.push({ type: 'quotaMet' });
  }
}
