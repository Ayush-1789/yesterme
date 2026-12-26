import { ARENA, BULLET, PLAYER } from '../../config/balance';
import { FIGHTER, GEAR, GEARS, PHASES, ULTS, type ExtraAttackId, type OnlineArenaId, type OnlineModeId } from '../../config/online';
import type { ShipId } from '../../config/ships';
import type { UpgradeId } from '../../config/upgrades';
import { BTN, GONE, commandAim, slotOf } from '../command';
import { AIM_STEPS, Rng, aimAlong, clamp, cosAim, dist2, root, sinAim, touching, turnAim } from '../math';
import { createMind, type Mind } from './mind';
import { bend, carry, createPlace, turnPlace, type Place } from './places';
import { Past, copyPlain, hashPlain } from './plain';
import { fallen, isHelper, stepHelper, unleash } from './ultimates';

/** What a match is about. Everybody starts from the same one. */
export interface Plan {
  mode: OnlineModeId;
  seed: number;
  /** One for each player: whose side they are on. In Be the boss, the boss is side 0. */
  sides: readonly number[];
  attacks: readonly ExtraAttackId[];
  /** What each player flies. Only the ultimate and the looks differ online. */
  ships: readonly ShipId[];
  /** Null: the plain arena. */
  arena: OnlineArenaId | null;
  /** Which players are played by the computer: every phone works out the same moves for them. */
  bots: readonly boolean[];
}

/**
 * pick: everybody chooses an upgrade. ready: the countdown. rest: how the round went.
 */
export type Phase = 'pick' | 'ready' | 'play' | 'rest' | 'over';

/** What a player flies, the boss included. */
export interface Ship {
  seat: number;
  side: number;
  x: number;
  y: number;
  /** Where it was a tick ago, for drawing in between. */
  fromX: number;
  fromY: number;
  aim: number;
  radius: number;
  health: number;
  most: number;
  /** Ticks since it was last hurt. */
  unhurt: number;
  cooldown: number;
  dashTicks: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
  pushX: number;
  pushY: number;
  /** Ticks it cannot be hurt. */
  safe: number;
  /** In the fight: it can shoot, and be shot. */
  in: boolean;
  /** This player has left the match for good. */
  gone: boolean;
  /** Ticks until something that keeps touching it hurts again. */
  sore: number;
  /** Who hurt it last, and how long ago. */
  hurtBy: number;
  hurtAgo: number;
  picks: UpgradeId[];
  /** What it can choose from right now. */
  offers: UpgradeId[];
  /** Ticks until its shield is back. 0: it is up, if it has one. */
  shield: number;
  blades: number;
  /** Cores it carries. */
  load: number;
  /** Ticks spent on something slow: raiding, or being revived. */
  work: number;
  /** Carries the golden core. */
  gold: boolean;
  /** Towards its ultimate, in ticks. */
  charge: number;
  /** Ticks it cannot move, and ticks its rivals cannot see it. */
  still: number;
  cloak: number;
  /** Has just come out of a wormhole. */
  through: boolean;
}

export type BodyKind = 'chaser' | 'sniper' | 'mine' | 'laser' | 'crew' | 'minion' | 'guard' | 'cage' | 'past' | 'decoy' | 'double';

/** Everything else that moves or can be shot. */
export interface Body {
  id: number;
  kind: BodyKind;
  /** -1: nobody's. */
  side: number;
  /** The player it belongs to, or -1. */
  seat: number;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  aim: number;
  radius: number;
  health: number;
  most: number;
  /** Whether bullets hit it. */
  solid: boolean;
  /** Ticks until it does its next thing, or is there again. */
  wait: number;
  /** What it is doing, and for how much longer. */
  act: number;
  cooldown: number;
  sore: number;
  load: number;
  work: number;
  past: Past | null;
  shield: number;
  still: number;
}

export interface Shot {
  id: number;
  side: number;
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  speed: number;
  left: number;
  damage: number;
  radius: number;
  bounces: number;
  turn: number;
  pierces: boolean;
  /** Fired by a past self, a sniper or a boss: drawn as a ball. */
  ball: boolean;
  /** What a piercing bullet has been through: seats, and bodies as -1 - id. */
  hit: number[];
  /** Ticks it hangs in the air. */
  still: number;
  /** How often the arena has sent it another way. */
  bent: number;
}

/** Goes off once somebody is near, or after its fuse. */
export interface Mine {
  side: number;
  seat: number;
  x: number;
  y: number;
  arm: number;
  life: number;
  /** -1: nobody has set it off yet. */
  fuse: number;
  trigger: number;
  blast: number;
  hit: number;
  /** Only its own side can see it. */
  hidden: boolean;
}

/** A line from a point to the edge of the arena. */
export interface Beam {
  side: number;
  seat: number;
  x: number;
  y: number;
  aim: number;
  /** Until it burns. */
  warn: number;
  left: number;
  hit: number;
}

export interface FightEvent {
  type: 'shot' | 'dash' | 'hit' | 'down' | 'back' | 'bodyHit' | 'bodyDown' | 'blast' | 'blocked' | 'shield' | 'core' | 'bank'
    | 'steal' | 'warn' | 'ring' | 'stun' | 'enter' | 'weak' | 'dark' | 'pick' | 'count' | 'go' | 'half' | 'won' | 'lost'
    | 'ult' | 'bounce' | 'gold';
  /** Whose it is, or -1. */
  seat: number;
  x: number;
  y: number;
  /** How big an explosion or an ultimate is, or how much a hit did. */
  size: number;
}

/** What you see of your own actions before anybody else has confirmed them. */
const OWN: ReadonlySet<FightEvent['type']> = new Set(['shot', 'dash']);
export const isOwn = (e: FightEvent, seat: number): boolean => e.seat === seat && OWN.has(e.type);

const DIAGONAL = 0.7071067811865476;
const HEALS_FROM = FIGHTER.healAfter;
export const SORE = 27;

export interface Gun {
  side: number;
  seat: number;
  x: number;
  y: number;
  aim: number;
  picks: readonly UpgradeId[];
}

export const gearLevel = (picks: readonly UpgradeId[], id: UpgradeId): number =>
  Math.min(GEAR.levels, picks.reduce((n, p) => (p === id ? n + 1 : n), 0));

/**
 * What the online modes share: ships, bullets, upgrades and the order of a match. Deterministic,
 * like the rest of sim/: phones only swap inputs, and all work out the same fight.
 */
export abstract class Fight {
  tick = 0;
  phase: Phase = 'ready';
  /** Ticks left in this phase, unless it is play. */
  left: number = PHASES.ready;
  round = 1;
  ships: Ship[] = [];
  bodies: Body[] = [];
  shots: Shot[] = [];
  mines: Mine[] = [];
  beams: Beam[] = [];
  /** The sides that won, once it is over. None: a draw. */
  winners: number[] = [];
  /** What happened in the last step. */
  events: FightEvent[] = [];
  /** Where it is played, if not in the plain arena. */
  scene: Place | null = null;
  /** What the computer players have in mind. */
  minds: (Mind | null)[];
  protected dice: number;
  protected nextId = 1;

  constructor(readonly plan: Plan) {
    this.dice = plan.seed >>> 0;
    this.minds = plan.sides.map((_, seat) => (plan.bots[seat] ? createMind(plan.seed + seat * 7919) : null));
    this.scene = createPlace(plan.arena);
    this.ships = plan.sides.map((side, seat) => ({
      seat, side, x: 0, y: 0, fromX: 0, fromY: 0, aim: 0, radius: PLAYER.radius, health: FIGHTER.health, most: FIGHTER.health,
      unhurt: 0, cooldown: 0, dashTicks: 0, dashCooldown: 0, dashX: 0, dashY: 0, pushX: 0, pushY: 0, safe: 0, in: true,
      gone: false, sore: 0, hurtBy: -1, hurtAgo: 0, picks: [], offers: [], shield: 0, blades: 0, load: 0, work: 0,
      gold: false, charge: 0, still: 0, cloak: 0, through: false,
    }));
  }

  /** One tick of play. */
  protected abstract play(commands: readonly number[]): void;
  /** Puts everybody in place for a round. */
  protected abstract setUp(): void;
  /** A ship is out of health. by: whose doing it was, or -1. */
  protected abstract fell(ship: Ship, by: number): void;
  /** A player has left for good. */
  protected abstract leaves(ship: Ship): void;
  /** After the rest: the next round, or the end. */
  protected abstract goOn(): void;

  copy(): this {
    const other = Object.create(Object.getPrototypeOf(this) as object) as this;
    for (const key of Object.keys(this) as (keyof this)[]) {
      other[key] = key === 'plan' ? this[key] : key === 'events' ? ([] as never) : copyPlain(this[key]);
    }
    return other;
  }

  hash(): number {
    let h = 0x811c9dc5;
    for (const [key, value] of Object.entries(this)) if (key !== 'plan' && key !== 'events') h = hashPlain(value, h);
    return h;
  }

  step(commands: readonly number[]): void {
    this.tick++;
    this.events = [];
    for (const s of this.ships) {
      s.fromX = s.x;
      s.fromY = s.y;
      if (commands[s.seat]! & GONE && !s.gone) {
        s.gone = true;
        s.offers = [];
        if (this.phase !== 'over') this.leaves(s);
      }
    }
    for (const b of this.bodies) {
      b.fromX = b.x;
      b.fromY = b.y;
    }
    const { phase } = this;
    if (phase === 'play') {
      this.play(commands);
      return;
    }
    for (const s of this.ships) if (s.in && !s.gone) s.aim = commandAim(commands[s.seat]!);
    if (phase === 'over') return;
    this.left--;
    if (phase === 'pick') this.choose(commands);
    else if (phase === 'ready') {
      if (this.left > 0 && this.left <= PHASES.ready && this.left % 60 === 0) this.say('count', -1, 0, 0);
      if (this.left <= 0) {
        this.phase = 'play';
        this.say('go', -1, 0, 0);
      }
    } else if (this.left <= 0) this.goOn();
  }

  /** What this player can hurt, and how it moves. */
  targets(seat: number): { x: number; y: number; vx: number; vy: number }[] {
    const own = this.ships[seat]!;
    return [
      ...this.ships.filter((s) => s.in && !s.cloak && s.side !== own.side),
      ...this.bodies.filter((b) => b.solid && b.side !== own.side && b.kind !== 'cage'),
    ].map((t) => ({ x: t.x, y: t.y, vx: t.x - t.fromX, vy: t.y - t.fromY }));
  }

  /** Too big for bumpers, belts and wormholes, and only slowed down where others stop. */
  isHuge(_ship: Ship): boolean {
    return false;
  }

  say(type: FightEvent['type'], seat: number, x: number, y: number, size = 0): void {
    this.events.push({ type, seat, x, y, size });
  }

  random(): number {
    const rng = new Rng(this.dice);
    const n = rng.next();
    this.dice = rng.state;
    return n;
  }

  protected finish(winners: number[]): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.left = 0;
    this.winners = winners;
    this.clear();
    this.say('won', -1, 0, 0);
  }

  protected clear(): void {
    this.shots = [];
    this.mines = [];
    this.beams = [];
  }

  // Upgrades

  /** Everyone in seats gets three upgrades to choose from, at the same time. */
  protected offer(seats: readonly number[]): void {
    this.phase = 'pick';
    this.left = PHASES.pick;
    for (const s of this.ships) s.offers = [];
    for (const seat of seats) {
      const s = this.ships[seat]!;
      if (s.gone) continue;
      const pool = GEARS.map((g) => g.id).filter((id) => gearLevel(s.picks, id) < GEAR.levels);
      while (s.offers.length < GEAR.offers) s.offers.push(...pool.splice(Math.floor(this.random() * pool.length), 1));
    }
  }

  private choose(commands: readonly number[]): void {
    for (const s of this.ships) {
      if (!s.offers.length) continue;
      const slot = slotOf(commands[s.seat]!);
      const pick = s.offers[slot ? slot - 1 : this.left <= 0 ? Math.floor(this.random() * GEAR.offers) : -1];
      if (!pick) continue;
      s.picks.push(pick);
      s.offers = [];
      s.shield = 0;
      this.say('pick', s.seat, s.x, s.y);
    }
    if (this.ships.some((s) => s.offers.length)) return;
    this.picked();
  }

  /** Everybody has chosen. */
  protected picked(): void {
    this.setUp();
    this.phase = 'ready';
    this.left = PHASES.ready;
  }

  // Ships

  protected place(ship: Ship, x: number, y: number, health = ship.most): void {
    Object.assign(ship, {
      x, y, fromX: x, fromY: y, health, in: !ship.gone, safe: FIGHTER.safe, cooldown: 0, dashCooldown: 0, dashTicks: 0,
      pushX: 0, pushY: 0, unhurt: 0, sore: 0, hurtBy: -1, hurtAgo: 0, load: 0, work: 0,
      gold: false, still: 0, cloak: 0, through: false,
    });
  }

  /** Flies and shoots like a ship in the rest of the game. */
  protected steer(s: Ship, cmd: number, speed = 1): void {
    if (s.still > 0) {
      s.still--;
      return;
    }
    s.aim = commandAim(cmd);
    if (s.safe > 0) s.safe--;
    if (s.cooldown > 0) s.cooldown--;
    if (s.dashCooldown > 0) s.dashCooldown--;
    if (s.sore > 0) s.sore--;
    if (s.shield > 0 && --s.shield === 0) this.say('shield', s.seat, s.x, s.y);
    if (s.cloak > 0) s.cloak--;
    s.charge = Math.min(ULTS.charge, s.charge + 1);
    s.hurtAgo++;
    if (++s.unhurt > HEALS_FROM) s.health = Math.min(s.most, s.health + FIGHTER.heal);
    const [mx, my] = direction(cmd);
    if (cmd & BTN.dash && s.dashCooldown === 0) {
      const still = mx === 0 && my === 0;
      s.dashX = still ? cosAim(s.aim) : mx;
      s.dashY = still ? sinAim(s.aim) : my;
      s.dashTicks = PLAYER.dashTicks;
      s.dashCooldown = PLAYER.dashCooldown;
      this.say('dash', s.seat, s.x, s.y);
      this.dropMines(s);
    }
    if (s.dashTicks > 0) {
      s.x += s.dashX * PLAYER.dashSpeed;
      s.y += s.dashY * PLAYER.dashSpeed;
      s.safe = Math.max(s.safe, 1);
      const level = gearLevel(s.picks, 'blast');
      if (--s.dashTicks === 0 && level) this.explode(s.x, s.y, GEAR.blast.radius[level - 1]!, GEAR.blast.hit, s.side, s.seat);
    } else {
      s.x += mx * PLAYER.speed * speed;
      s.y += my * PLAYER.speed * speed;
    }
    this.drift(s);
    if (this.scene) carry(this, this.scene, s);
    this.cut(s);
    if (cmd & BTN.ultimate && s.charge >= ULTS.charge) unleash(this, s);
    if (cmd & BTN.fire && s.cooldown === 0) this.shoot(s);
  }

  /** Wears off a push, and keeps a ship in the arena. */
  protected drift(s: Ship): void {
    s.x = clamp(s.x + s.pushX, s.radius, ARENA.w - s.radius);
    s.y = clamp(s.y + s.pushY, s.radius, ARENA.h - s.radius);
    s.pushX *= 0.8;
    s.pushY *= 0.8;
  }

  private shoot(s: Ship): void {
    const heavy = gearLevel(s.picks, 'heavy');
    const rapid = gearLevel(s.picks, 'rapid');
    const cooldown = rapid ? GEAR.rapid.cooldown[rapid - 1]! : FIGHTER.cooldown;
    s.cooldown = Math.round(heavy ? cooldown * GEAR.heavy.slower : cooldown);
    this.fire(s, 1, false);
    this.say('shot', s.seat, s.x + cosAim(s.aim) * BULLET.muzzle, s.y + sinAim(s.aim) * BULLET.muzzle);
    if (!heavy) return;
    s.pushX -= cosAim(s.aim) * GEAR.heavy.kick;
    s.pushY -= sinAim(s.aim) * GEAR.heavy.kick;
  }

  /** One pull of the trigger, with everything the upgrades add. */
  fire(from: Gun, speed: number, ball: boolean): void {
    const level = (id: UpgradeId) => gearLevel(from.picks, id);
    const [heavy, split, long, bounce, pierce, seek, tail] = [
      level('heavy'), level('split'), level('longshot'), level('ricochet'), level('piercer'), level('seeker'), level('tail'),
    ];
    let damage: number = FIGHTER.bullet;
    if (heavy) damage *= GEAR.heavy.damage[heavy - 1]!;
    if (pierce) damage *= GEAR.piercer.damage[pierce - 1]!;
    damage = Math.min(damage, FIGHTER.mostBullet);
    const shot = (aim: number, share: number) => this.launch({
      side: from.side, seat: from.seat, x: from.x + cosAim(aim) * BULLET.muzzle, y: from.y + sinAim(aim) * BULLET.muzzle, aim,
      speed: BULLET.speed * speed, left: BULLET.range * (long ? GEAR.longshot.range[long - 1]! : 1), damage: damage * share,
      // Past selves keep the narrower ones: nobody aims those.
      radius: (heavy ? GEAR.heavy.radius[heavy - 1]! : BULLET.radius + BULLET.wider) - (ball ? BULLET.wider : 0), ball,
      bounces: bounce ? GEAR.ricochet.bounces[bounce - 1]! : 0, turn: seek ? GEAR.seeker.turn[seek - 1]! : 0, pierces: pierce > 0,
    });
    const bullets = split ? GEAR.split.bullets[split - 1]! : 1;
    for (let i = 0; i < bullets; i++) {
      shot(from.aim + (i - (bullets - 1) / 2) * GEAR.split.spread, split ? GEAR.split.damage : 1);
    }
    if (tail) shot(from.aim + AIM_STEPS / 2, GEAR.tail.damage);
    if (tail > 1) for (const side of [-1, 1]) shot(from.aim + (side * AIM_STEPS) / 4, GEAR.tail.damage);
  }

  launch(shot: Omit<Shot, 'id' | 'vx' | 'vy' | 'hit' | 'bounces' | 'turn' | 'pierces' | 'still' | 'bent'> & Partial<Shot>): void {
    const aim = Math.round(shot.aim) & (AIM_STEPS - 1);
    this.shots.push({
      bounces: 0, turn: 0, pierces: false, still: 0, bent: 0, ...shot,
      id: this.nextId++, aim, vx: cosAim(aim) * shot.speed, vy: sinAim(aim) * shot.speed, hit: [],
    });
  }

  private dropMines(s: Ship): void {
    const level = gearLevel(s.picks, 'mines');
    const { count, arm, life, trigger, blast, hit } = GEAR.mines;
    for (let i = 0; i < (level ? count[level - 1]! : 0); i++) {
      this.mines.push({
        side: s.side, seat: s.seat, x: s.x - i * s.dashX * 45, y: s.y - i * s.dashY * 45, arm, life, fuse: -1, trigger, blast, hit, hidden: false,
      });
    }
  }

  /** Where the blades of a ship are right now. */
  blades(s: Ship): { x: number; y: number }[] {
    const level = gearLevel(s.picks, 'orbital');
    const count = level && s.in ? GEAR.orbital.blades[level - 1]! : 0;
    return Array.from({ length: count }, (_, i) => {
      const aim = s.blades + (i * AIM_STEPS) / count;
      return { x: s.x + cosAim(aim) * GEAR.orbital.away, y: s.y + sinAim(aim) * GEAR.orbital.away };
    });
  }

  private cut(s: Ship): void {
    if (!gearLevel(s.picks, 'orbital')) return;
    s.blades = (s.blades + GEAR.orbital.turn) & (AIM_STEPS - 1);
    for (const { x, y } of this.blades(s)) {
      for (const o of this.ships) {
        if (o.in && o.side !== s.side && o.sore === 0 && touching(x, y, GEAR.orbital.radius, o.x, o.y, o.radius)
          && this.hurt(o, GEAR.orbital.hit, s.seat, x, y)) o.sore = GEAR.orbital.again;
      }
      for (const b of this.bodies) {
        if (!b.solid || b.side === s.side || b.sore > 0 || !touching(x, y, GEAR.orbital.radius, b.x, b.y, b.radius)) continue;
        b.sore = GEAR.orbital.again;
        this.hurtBody(b, GEAR.orbital.hit, s.seat);
      }
    }
  }

  /** Whether it did anything. by: whose doing, or -1 for the arena. */
  hurt(s: Ship, damage: number, by: number, x = s.x, y = s.y): boolean {
    if (!s.in || s.safe > 0 || this.phase !== 'play') return false;
    const shield = gearLevel(s.picks, 'shield');
    if (shield && s.shield === 0) {
      s.shield = GEAR.shield.back[shield - 1]!;
      this.say('blocked', s.seat, x, y);
      return true;
    }
    s.health -= s.still > 0 && !this.isHuge(s) ? damage * ULTS.stop.share : damage;
    s.unhurt = 0;
    if (by >= 0) {
      this.credit(by, damage * (this.isHuge(s) ? ULTS.boss : 1));
      s.hurtBy = by;
      s.hurtAgo = 0;
    }
    this.say('hit', s.seat, x, y, damage);
    if (s.health > 0) return true;
    s.health = 0;
    s.in = false;
    s.dashTicks = 0;
    this.say('down', s.seat, s.x, s.y);
    this.fell(s, by);
    return true;
  }

  /** Hitting something charges your ultimate. */
  private credit(seat: number, damage: number): void {
    const s = this.ships[seat]!;
    s.charge = Math.min(ULTS.charge, s.charge + Math.round((ULTS.hit * damage) / FIGHTER.bullet));
  }

  // Everything else

  body(kind: BodyKind, more: Partial<Body> & { x: number; y: number }): Body {
    const b: Body = {
      id: this.nextId++, kind, side: -1, seat: -1, fromX: more.x, fromY: more.y, aim: 0, radius: 14, health: 1, most: more.health ?? 1,
      solid: true, wait: 0, act: 0, cooldown: 0, sore: 0, load: 0, work: 0, past: null, shield: 0, still: 0, ...more,
    };
    this.bodies.push(b);
    return b;
  }

  protected hurtBody(b: Body, damage: number, by: number): void {
    if (gearLevel(b.past?.picks ?? [], 'shield') && b.shield === 0) {
      b.shield = 1;
      this.say('blocked', b.seat, b.x, b.y);
      return;
    }
    b.health -= damage;
    if (by >= 0) this.credit(by, damage * ULTS.body);
    this.say(b.health > 0 ? 'bodyHit' : 'bodyDown', b.seat, b.x, b.y);
    if (b.health > 0) return;
    if (isHelper(b)) fallen(this, b);
    else this.broke(b, by);
  }

  /** A body is out of health. Usually it is simply gone. */
  protected broke(b: Body, _by: number): void {
    this.bodies = this.bodies.filter((o) => o !== b);
  }

  /** huge: what it does to a boss. */
  explode(x: number, y: number, radius: number, damage: number, side: number, seat: number, huge = damage): void {
    this.say('blast', seat, x, y, radius);
    for (const s of this.ships) if (s.side !== side && touching(x, y, radius, s.x, s.y, s.radius)
      && this.hurt(s, this.isHuge(s) ? huge : damage, seat)) s.safe = Math.max(s.safe, FIGHTER.shaken);
    for (const b of [...this.bodies]) {
      if (b.solid && b.side !== side && touching(x, y, radius, b.x, b.y, b.radius)) this.hurtBody(b, damage, seat);
    }
  }

  /** What a bullet does to a ship, before it is halved, blocked or worse. */
  protected damageOf(shot: Shot, _ship: Ship): number {
    return shot.damage;
  }

  /** Whether a bullet flies past a body it would otherwise hit. */
  protected ignores(_shot: Shot, _body: Body): boolean {
    return false;
  }

  protected fly(): void {
    if (this.scene) turnPlace(this, this.scene);
    for (const b of [...this.bodies]) {
      if (b.sore > 0) b.sore--;
      if (isHelper(b)) stepHelper(this, b);
    }
    const { shots } = this;
    this.shots = [];
    // Wormholes add new ones on the way.
    const left = shots.filter((s) => this.move(s));
    this.shots.unshift(...left);
  }

  private move(s: Shot): boolean {
    if (s.still > 0) {
      s.still--;
      return true;
    }
    if (s.turn) this.seek(s);
    s.x += s.vx;
    s.y += s.vy;
    s.left -= s.speed;
    if (s.left <= 0) return false;
    const [outX, outY] = [s.x < 0 || s.x > ARENA.w, s.y < 0 || s.y > ARENA.h];
    if (outX || outY) {
      if (s.bounces-- <= 0) return false;
      if (outX) s.vx = -s.vx;
      if (outY) s.vy = -s.vy;
      s.x = clamp(s.x, 0, ARENA.w);
      s.y = clamp(s.y, 0, ARENA.h);
      s.aim = aimAlong(s.vx, s.vy);
    }
    if (this.scene) bend(this, this.scene, s);
    for (const b of this.bodies) {
      if (!b.solid || b.side === s.side || s.hit.includes(-1 - b.id) || this.ignores(s, b)) continue;
      if (!touching(s.x, s.y, s.radius, b.x, b.y, b.radius)) continue;
      this.hurtBody(b, s.damage, s.seat);
      if (!s.pierces || b.kind === 'guard' || b.kind === 'cage') return false;
      s.hit.push(-1 - b.id);
    }
    for (const o of this.ships) {
      if (!o.in || o.side === s.side || s.hit.includes(o.seat) || !touching(s.x, s.y, s.radius, o.x, o.y, o.radius)) continue;
      if (!this.hurt(o, this.damageOf(s, o), s.seat, s.x, s.y)) continue;
      if (!s.pierces) return false;
      s.hit.push(o.seat);
    }
    return true;
  }

  private seek(s: Shot): void {
    let nearest = GEAR.seeker.sight * GEAR.seeker.sight;
    let to: number | null = null;
    const consider = (x: number, y: number) => {
      const d = dist2(s.x, s.y, x, y);
      if (d >= nearest) return;
      nearest = d;
      to = aimAlong(x - s.x, y - s.y);
    };
    for (const o of this.ships) if (o.in && !o.cloak && o.side !== s.side && !s.hit.includes(o.seat)) consider(o.x, o.y);
    for (const b of this.bodies) if (b.solid && b.side !== s.side && b.kind !== 'cage' && !s.hit.includes(-1 - b.id)) consider(b.x, b.y);
    if (to === null) return;
    s.aim = turnAim(s.aim, to, s.turn);
    s.vx = cosAim(s.aim) * s.speed;
    s.vy = sinAim(s.aim) * s.speed;
  }

  protected tickMines(): void {
    this.mines = this.mines.filter((m) => {
      if (m.arm > 0) m.arm--;
      if (m.fuse > 0 && --m.fuse === 0) {
        this.explode(m.x, m.y, m.blast, m.hit, m.side, m.seat);
        return false;
      }
      if (--m.life <= 0 && m.fuse < 0) return false;
      if (m.arm > 0 || m.fuse >= 0) return true;
      const near = (o: { x: number; y: number; radius: number }) => touching(m.x, m.y, m.trigger, o.x, o.y, o.radius);
      if (this.ships.some((s) => s.in && s.side !== m.side && near(s)) || this.bodies.some((b) => b.solid && b.side !== m.side && near(b))) {
        m.fuse = GEAR.mines.fuse;
        m.hidden = false;
        this.say('warn', m.seat, m.x, m.y);
      }
      return true;
    });
  }

  /** aimFor: turns a beam before it burns whoever is in it. */
  protected tickBeams(aimFor: (beam: Beam) => void): void {
    this.beams = this.beams.filter((b) => {
      if (this.ships[b.seat]!.still > 0) return true;
      aimFor(b);
      if (b.warn > 0) {
        if (--b.warn === 0) this.say('stun', b.seat, b.x, b.y);
        return true;
      }
      for (const s of this.ships) {
        if (s.in && s.side !== b.side && s.sore === 0 && inBeam(b, s) && this.hurt(s, b.hit, b.seat)) s.sore = SORE;
      }
      return --b.left > 0;
    });
  }
}

export const BEAM_WIDTH = 9;

function inBeam(b: Beam, s: Ship): boolean {
  const [dx, dy] = [s.x - b.x, s.y - b.y];
  const along = dx * cosAim(b.aim) + dy * sinAim(b.aim);
  const across = dy * cosAim(b.aim) - dx * sinAim(b.aim);
  return along > 0 && Math.abs(across) < BEAM_WIDTH + s.radius;
}

/** Where the movement buttons point, at most 1 long. */
export function direction(cmd: number): [number, number] {
  const mx = (cmd & BTN.right ? 1 : 0) - (cmd & BTN.left ? 1 : 0);
  const my = (cmd & BTN.down ? 1 : 0) - (cmd & BTN.up ? 1 : 0);
  return mx && my ? [mx * DIAGONAL, my * DIAGONAL] : [mx, my];
}

/** Steps towards a point without going past it. */
export function towards(from: { x: number; y: number }, x: number, y: number, speed: number): number {
  const d = root(dist2(from.x, from.y, x, y));
  if (d <= speed) {
    from.x = x;
    from.y = y;
    return 0;
  }
  from.x += ((x - from.x) / d) * speed;
  from.y += ((y - from.y) / d) * speed;
  return d - speed;
}
