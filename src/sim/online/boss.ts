import { ARENA, PLAYER } from '../../config/balance';
import { ATTACKS, BOSS as RULES, FIGHTER, GEAR, PAST, PHASES, type AttackId } from '../../config/online';
import { BTN, commandAim, slotOf } from '../command';
import { AIM_STEPS, aimAlong, aimOff, clamp, cosAim, dist2, root, sinAim, touching, turnAim } from '../math';
import { Fight, direction, towards, type Body, type Plan, type Ship, type Shot } from './fight';
import { Past } from './plain';

/** What the boss is doing. */
interface Act {
  id: AttackId;
  /** Ticks until it happens, and then how long it goes on. */
  warn: number;
  left: number;
  aim: number;
  /** The place it is meant for, and the player, or -1. */
  x: number;
  y: number;
  seat: number;
}

const STARTS = [[200, 360], [240, 150], [240, 570]] as const;
const HUNTERS = 1;
const OURS = 0;

/** One player is a huge boss, and the others have to bring it down in time. */
export class Boss extends Fight {
  readonly boss: number;
  /** Ticks left of the fight. */
  time: number = RULES.ticks;
  energy: number = RULES.energy;
  act: Act | null = null;
  /** Until the next attack can start. */
  recover = 0;
  /** The cannon: first until it fires, then until it can again. */
  gun = 0;
  /** Where the armour is open, and for how long. all: while stunned. */
  weak = { aim: 0, left: 0, all: false };
  hole: { x: number; y: number; left: number } | null = null;
  /** Ticks of blackout left. */
  dark = 0;
  /** Your past: once, from half health on. */
  past: 'locked' | 'ready' | 'used' = 'locked';
  private summons = 0;
  /** The last seconds of each player. */
  private diary: number[][];

  constructor(plan: Plan) {
    super(plan);
    this.boss = plan.sides.indexOf(OURS);
    this.diary = plan.sides.map(() => []);
    const hunters = plan.sides.length - 1;
    const boss = this.ships[this.boss]!;
    boss.radius = RULES.radius;
    for (const s of this.hunters) s.most = RULES.hunters[hunters - 1]!;
    boss.most = boss.health = RULES.health[hunters - 1]!;
    this.setUp();
    this.offer(this.hunters.map((s) => s.seat));
  }

  get hunters(): Ship[] {
    return this.ships.filter((s) => s.side === HUNTERS);
  }

  override isHuge(ship: Ship): boolean {
    return ship.seat === this.boss;
  }

  /** The attacks on the boss's three extra buttons. */
  get extras(): readonly AttackId[] {
    return this.plan.attacks;
  }

  canStart(id: AttackId): boolean {
    if (id === 'cannon') return this.gun === 0 && !this.act && !(this.weak.all && this.weak.left);
    return !this.act && this.recover === 0 && !(this.weak.all && this.weak.left) && this.energy >= ATTACKS[id].cost
      && (id !== 'past' || this.past === 'ready') && (id !== 'hole' || !this.hole)
      && (id !== 'cage' || !this.bodies.some((b) => b.kind === 'cage'));
  }

  protected setUp(): void {
    this.clear();
    this.hunters.forEach((s, i) => {
      const [x, y] = STARTS[i]!;
      this.place(s, x, y);
    });
    const boss = this.ships[this.boss]!;
    this.place(boss, 960, 360);
    boss.aim = AIM_STEPS / 2;
  }

  /** Half way through, everybody stays where they are. */
  protected override picked(): void {
    if (this.past === 'locked') {
      super.picked();
      if (!this.plan.bots[this.boss]) this.left += RULES.brief;
      return;
    }
    for (const s of this.ships) if (s.in) s.safe = FIGHTER.safe;
    this.phase = 'ready';
    this.left = PHASES.readyAgain;
  }

  protected goOn(): void {}

  protected play(commands: readonly number[]): void {
    const boss = this.ships[this.boss]!;
    for (const s of this.hunters) {
      if (s.gone) continue;
      if (s.in) this.steer(s, commands[s.seat]!);
      else this.lie(s);
      this.write(s, commands[s.seat]!);
    }
    this.lead(boss, commands[this.boss]!);
    this.pull();
    this.jail();
    for (const b of [...this.bodies]) this.live(b);
    this.ram(boss);
    this.fly();
    this.tickMines();
    this.tickBeams((beam) => {
      beam.x = boss.x;
      beam.y = boss.y;
      beam.aim = boss.aim;
    });
    if (this.dark > 0) this.dark--;
    this.judge();
  }

  private judge(): void {
    if (this.phase !== 'play') return;
    const boss = this.ships[this.boss]!;
    if (!boss.in) this.finish([HUNTERS]);
    else if (--this.time <= 0 || this.hunters.every((s) => !s.in)) this.finish([OURS]);
    else if (this.past === 'locked' && boss.health <= boss.most / 2) {
      this.past = 'ready';
      this.clear();
      this.act = null;
      this.hole = null;
      this.dark = 0;
      this.say('half', this.boss, boss.x, boss.y);
      this.offer(this.hunters.map((s) => s.seat));
      if (!this.hunters.some((s) => s.offers.length)) this.picked();
    }
  }

  // Hunters

  private write(s: Ship, cmd: number): void {
    const diary = this.diary[s.seat]!;
    diary.push(s.x, s.y, s.aim, (s.in && cmd & BTN.fire ? Past.FIRE : 0) | (s.in ? 0 : Past.AWAY));
    const most = RULES.past.ticks * Past.WIDTH;
    if (diary.length > most * 1.5) diary.splice(0, diary.length - most);
  }

  /** Down, and waiting for a friend. */
  private lie(s: Ship): void {
    const { reach, ticks, health } = RULES.revive;
    const helper = this.hunters.find((o) => o.in && touching(o.x, o.y, 0, s.x, s.y, reach));
    if (!helper) {
      s.work = Math.max(0, s.work - 1);
      return;
    }
    if (++s.work < ticks) return;
    this.place(s, s.x, s.y, health);
    this.say('back', s.seat, s.x, s.y);
  }

  protected fell(s: Ship): void {
    s.work = 0;
    this.bodies = this.bodies.filter((b) => b.kind !== 'cage' || b.seat !== s.seat);
  }

  protected leaves(s: Ship): void {
    s.in = false;
    if (s.side === OURS) this.finish([HUNTERS]);
    else if (this.hunters.every((o) => o.gone)) this.finish([OURS]);
    else this.bodies = this.bodies.filter((b) => b.kind !== 'cage' || b.seat !== s.seat);
  }

  // The boss

  /** Whether a hit from here goes into the weak spot. */
  private open(boss: Ship, x: number, y: number): boolean {
    return this.weak.left > 0 && (this.weak.all
      || Math.abs(aimOff(this.weak.aim, aimAlong(x - boss.x, y - boss.y))) <= RULES.weak.wide);
  }

  protected override damageOf(shot: Shot, s: Ship): number {
    if (s.seat !== this.boss) return shot.damage;
    const open = this.open(s, shot.x, shot.y);
    if (open) this.say('weak', -1, shot.x, shot.y);
    return shot.damage * (open ? RULES.weak.scale : RULES.armour);
  }

  private lead(boss: Ship, cmd: number): void {
    boss.unhurt = 0;
    boss.safe = 0;
    if (boss.still > 0) {
      boss.still--;
      return;
    }
    if (boss.sore > 0) boss.sore--;
    if (this.recover > 0) this.recover--;
    if (this.weak.left > 0) this.weak.left--;
    this.energy = Math.min(RULES.energy, this.energy + RULES.refill);
    const { act } = this;
    if (act) {
      this.follow(boss, act, commandAim(cmd));
      if (act.id !== 'charge') this.walk(boss, cmd, RULES.busy);
      this.carryOn(boss, act);
      return;
    }
    if (this.weak.all && this.weak.left > 0) {
      this.gun = 0;
      return;
    }
    this.weak.all = false;
    boss.aim = commandAim(cmd);
    this.walk(boss, cmd, 1);
    const slot = slotOf(cmd);
    const want: AttackId | null = cmd & BTN.ultimate ? 'past' : slot ? this.extras[slot - 1] ?? null
      : cmd & BTN.dash ? 'charge' : null;
    if (want && this.canStart(want)) this.begin(boss, want);
    else this.cannon(boss, (cmd & BTN.fire) !== 0);
  }

  private walk(boss: Ship, cmd: number, share: number): void {
    const [mx, my] = direction(cmd);
    boss.x += mx * RULES.speed * share;
    boss.y += my * RULES.speed * share;
    this.drift(boss);
  }

  /** Goes where the boss points at the moment it fires. */
  private cannon(boss: Ship, fires: boolean): void {
    const { warn, rest, shells, spread, speed, range, radius, hit, turn } = RULES.cannon;
    if (this.gun === 0) {
      if (fires) this.gun = warn + rest;
      return;
    }
    if (--this.gun !== rest) return;
    const [x, y] = [boss.x + cosAim(boss.aim) * boss.radius, boss.y + sinAim(boss.aim) * boss.radius];
    for (let i = 0; i < shells; i++) {
      const aim = boss.aim + (i - (shells - 1) / 2) * spread;
      this.launch({ side: OURS, seat: boss.seat, x, y, aim, speed, left: range, damage: hit, radius, turn, ball: true });
    }
    this.say('shot', boss.seat, x, y);
  }

  /** You can still aim during the warning, until shortly before the end. A laser can be steered all along. */
  private follow(boss: Ship, act: Act, aim: number): void {
    if (act.id === 'laser') {
      boss.aim = act.warn > RULES.lock ? aim : act.warn > 0 ? boss.aim : turnAim(boss.aim, aim, RULES.laser.turn);
      return;
    }
    if (act.id !== 'charge') boss.aim = aim;
    if (act.warn <= RULES.lock) return;
    if (act.id === 'charge') act.aim = boss.aim = aim;
    const target = act.seat < 0 ? undefined : this.ships[act.seat];
    if (target?.in) [act.x, act.y] = [target.x, target.y];
  }

  private begin(boss: Ship, id: AttackId): void {
    const { aim } = boss;
    const act: Act = { id, warn: RULES[id].warn, left: 0, aim, x: boss.x, y: boss.y, seat: -1 };
    if (id === 'hole' || id === 'cage' || id === 'mines') {
      const target = this.marked;
      if (!target) return;
      [act.x, act.y, act.seat] = [target.x, target.y, target.seat];
    } else if (id === 'laser') {
      const { warn, sweep, hit } = RULES.laser;
      act.left = sweep;
      this.beams.push({ side: OURS, seat: boss.seat, x: boss.x, y: boss.y, aim, warn, left: sweep, hit });
    }
    this.energy -= ATTACKS[id].cost;
    this.act = act;
    this.say('warn', boss.seat, act.x, act.y);
  }

  /** The player nearest to where the boss aims. Some attacks go for them. */
  get marked(): Ship | null {
    const boss = this.ships[this.boss]!;
    let best: Ship | null = null;
    let least = Infinity;
    for (const s of this.hunters) {
      const off = s.in && !s.cloak ? Math.abs(aimOff(boss.aim, aimAlong(s.x - boss.x, s.y - boss.y))) : Infinity;
      if (off < least) [best, least] = [s, off];
    }
    return best;
  }

  private carryOn(boss: Ship, act: Act): void {
    if (act.warn > 0) {
      if (--act.warn > 0) return;
      this.strike(boss, act);
      return;
    }
    act.left--;
    if (act.id === 'charge') {
      const { speed, stun } = RULES.charge;
      boss.x += cosAim(act.aim) * speed;
      boss.y += sinAim(act.aim) * speed;
      const [x, y] = [boss.x, boss.y];
      this.drift(boss);
      if (boss.x !== x || boss.y !== y) {
        this.say('stun', boss.seat, boss.x, boss.y);
        this.end(boss, stun, true);
        return;
      }
    }
    if (act.left > 0) return;
    if (act.id === 'ring') this.wave(boss, act.aim + AIM_STEPS / RULES.ring.bullets / 2);
    this.end(boss);
  }

  /** The attack is over, and the armour opens behind it. */
  private end(boss: Ship, ticks: number = RULES.weak.ticks, all = false): void {
    this.act = null;
    this.recover = RULES.recover;
    this.weak = { aim: (boss.aim + AIM_STEPS / 2) & (AIM_STEPS - 1), left: ticks, all };
  }

  private wave(boss: Ship, from: number): void {
    const { bullets, speed, range } = RULES.ring;
    this.say('ring', boss.seat, boss.x, boss.y);
    for (let i = 0; i < bullets; i++) {
      this.launch({
        side: OURS, seat: boss.seat, x: boss.x, y: boss.y, aim: from + (i * AIM_STEPS) / bullets, speed, left: range,
        damage: FIGHTER.bullet, radius: 8, ball: true,
      });
    }
  }

  private strike(boss: Ship, act: Act): void {
    const { x, y } = boss;
    switch (act.id) {
      case 'ring':
        this.wave(boss, act.aim);
        act.left = RULES.ring.again;
        return;
      case 'charge':
        this.say('ring', boss.seat, x, y);
        act.left = RULES.charge.most;
        return;
      case 'laser':
        return; // The beam does the rest.
      case 'hole':
        this.hole = { x: act.x, y: act.y, left: RULES.hole.ticks };
        break;
      case 'summon':
        this.summon(boss);
        break;
      case 'mines':
        this.sow(boss, act);
        break;
      case 'dark':
        this.dark = RULES.dark.ticks;
        this.say('dark', boss.seat, x, y);
        break;
      case 'cage': {
        const s = this.ships[act.seat]!;
        const { radius, health, ticks, alone } = RULES.cage;
        if (!s.in || s.safe > 0 || !touching(s.x, s.y, 0, act.x, act.y, radius)) break;
        const friends = this.hunters.some((o) => o.in && o !== s);
        this.body('cage', { x: act.x, y: act.y, side: OURS, seat: s.seat, radius, health, wait: friends ? ticks : alone });
        this.say('enter', s.seat, act.x, act.y);
        break;
      }
      case 'past':
        this.past = 'used';
        for (const s of this.hunters) {
          const past = new Past(this.diary[s.seat]!.slice(-RULES.past.ticks * Past.WIDTH), [...s.picks]);
          const start = past.at(0);
          if (!start || s.gone) continue;
          this.body('past', { x: start.x, y: start.y, aim: start.aim, side: OURS, seat: s.seat, radius: PAST.radius, health: PAST.health, past });
        }
        this.say('enter', boss.seat, x, y);
    }
    this.end(boss);
  }

  private summon(boss: Ship): void {
    const { chasers, health, radius, guard } = RULES.summon;
    if (this.summons++ % 2) {
      this.body('guard', { x: boss.x, y: boss.y, side: OURS, seat: boss.seat, radius: guard.radius, health: guard.health, wait: guard.ticks });
      return;
    }
    for (let i = 0; i < chasers; i++) {
      const aim = (i * AIM_STEPS) / chasers + AIM_STEPS / 8;
      this.body('minion', { x: boss.x + cosAim(aim) * 70, y: boss.y + sinAim(aim) * 70, side: OURS, seat: boss.seat, radius, health });
    }
  }

  private sow(boss: Ship, at: { x: number; y: number }): void {
    const { count, life, trigger, blast, hit, spread, apart } = RULES.mines;
    const sown: { x: number; y: number }[] = [];
    for (let tries = 0; sown.length < count && tries < 40; tries++) {
      const aim = Math.floor(this.random() * AIM_STEPS);
      const away = 90 + this.random() * (spread - 90);
      const x = clamp(at.x + cosAim(aim) * away, 30, ARENA.w - 30);
      const y = clamp(at.y + sinAim(aim) * away, 30, ARENA.h - 30);
      if (sown.some((o) => touching(x, y, apart, o.x, o.y, 0))) continue;
      sown.push({ x, y });
      this.mines.push({
        side: OURS, seat: boss.seat, x, y,
        arm: GEAR.mines.arm, life, fuse: -1, trigger, blast, hit, hidden: true,
      });
    }
  }

  /** Whoever it runs into is hurt and thrown aside. */
  private ram(boss: Ship): void {
    const charging = this.act?.id === 'charge' && this.act.warn === 0;
    for (const s of this.hunters) {
      if (!s.in || !touching(boss.x, boss.y, boss.radius, s.x, s.y, s.radius)) continue;
      const aim = aimAlong(s.x - boss.x || 1, s.y - boss.y);
      if (s.sore === 0 && this.hurt(s, charging ? RULES.charge.hit : RULES.ram.hit, boss.seat)) s.sore = RULES.ram.again;
      s.pushX = cosAim(aim) * RULES.ram.push;
      s.pushY = sinAim(aim) * RULES.ram.push;
    }
  }

  private pull(): void {
    const { hole } = this;
    if (!hole) return;
    const { radius, pull, core, hit, again } = RULES.hole;
    for (const s of this.hunters) {
      const d = root(dist2(hole.x, hole.y, s.x, s.y));
      if (!s.in || d > radius || s.dashTicks > 0) continue;
      const step = Math.min(d, pull * (1.25 - d / radius / 2));
      if (d > 1) {
        s.x += ((hole.x - s.x) / d) * step;
        s.y += ((hole.y - s.y) / d) * step;
      }
      if (d < core && s.sore === 0 && this.hurt(s, hit, this.boss)) s.sore = again;
    }
    if (--hole.left <= 0) this.hole = null;
  }

  /** Nobody gets out of a cage by flying. */
  private jail(): void {
    for (const cage of this.bodies) {
      if (cage.kind !== 'cage') continue;
      const s = this.ships[cage.seat]!;
      const d = root(dist2(cage.x, cage.y, s.x, s.y));
      if (d <= RULES.cage.inside) continue;
      s.x = cage.x + ((s.x - cage.x) / d) * RULES.cage.inside;
      s.y = cage.y + ((s.y - cage.y) / d) * RULES.cage.inside;
    }
  }

  /** The caged one cannot shoot their way out, but can still shoot at the boss. */
  protected override ignores(shot: Shot, b: Body): boolean {
    return b.kind === 'cage' && shot.seat === b.seat;
  }

  private live(b: Body): void {
    if (b.still > 0) {
      b.still--;
      return;
    }
    if (b.kind === 'cage') {
      if (--b.wait <= 0) this.bodies = this.bodies.filter((o) => o !== b);
      return;
    }
    if (b.kind === 'past') {
      this.repeat(b);
      return;
    }
    const target = this.nearest(b);
    if (!target) return;
    const { speed, hit, guard } = RULES.summon;
    if (b.kind === 'minion') {
      b.aim = turnAim(b.aim, aimAlong(target.x - b.x, target.y - b.y), 12);
      b.x += cosAim(b.aim) * speed;
      b.y += sinAim(b.aim) * speed;
      // They keep apart, so that one bullet does not go for all.
      for (const o of this.bodies) {
        if (o === b || o.kind !== 'minion' || !touching(b.x, b.y, 20, o.x, o.y, 20)) continue;
        b.x += b.x < o.x ? -1 : 1;
        b.y += b.y < o.y ? -1 : 1;
      }
      if (touching(b.x, b.y, b.radius, target.x, target.y, target.radius) && this.hurt(target, hit, this.boss)) {
        this.hurtBody(b, b.health, -1);
      }
    } else if (b.kind === 'guard') {
      const boss = this.ships[this.boss]!;
      const aim = aimAlong(target.x - boss.x, target.y - boss.y);
      b.aim = aim;
      towards(b, boss.x + cosAim(aim) * guard.away, boss.y + sinAim(aim) * guard.away, PLAYER.speed);
      if (--b.wait <= 0) this.bodies = this.bodies.filter((o) => o !== b);
    }
  }

  private repeat(b: Body): void {
    const then = b.past!.at(b.work++);
    if (!then) {
      this.bodies = this.bodies.filter((o) => o !== b);
      return;
    }
    b.solid = !then.away;
    [b.x, b.y] = [then.x, then.y];
    if (b.cooldown > 0) b.cooldown--;
    const target = this.nearest(b);
    b.aim = target ? aimAlong(target.x - b.x, target.y - b.y) : then.aim;
    if (!b.solid || !then.fires || b.cooldown > 0) return;
    b.cooldown = 18;
    this.fire({ side: OURS, seat: b.seat, x: b.x, y: b.y, aim: b.aim, picks: b.past!.picks }, PAST.bulletSpeed, true);
    this.say('shot', -1, b.x, b.y);
  }

  private nearest(b: Body): Ship | null {
    let found: Ship | null = null;
    let nearest = Infinity;
    for (const s of this.hunters) {
      const d = s.in && !s.cloak ? dist2(b.x, b.y, s.x, s.y) : Infinity;
      if (d < nearest) [found, nearest] = [s, d];
    }
    return found;
  }
}
