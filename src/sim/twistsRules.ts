import { ARENA, BULLET, CORE, PLAYER } from '../config/balance';
import { TWIST, type TwistId } from '../config/twists';
import type { ComboId } from '../config/upgrades';
import type { Build } from './build';
import { BTN } from './command';
import { blocksFront, wearShield } from './enemies';
import type { Bullet, Core, Ghost } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, touching } from './math';
import { Twist } from './twist';
import { BlackHole, Minefield, gapAim } from './twistsArena';

const without = (build: Build, ...ids: ComboId[]): ReadonlySet<ComboId> =>
  new Set([...build.combos].filter((c) => !ids.includes(c)));

export class OneBullet extends Twist {
  readonly id: TwistId = 'oneBullet';
  /** Lying on the floor, or on its way out of here with a Thief. Null: loaded or in the air. */
  loose: { x: number; y: number; taken: boolean } | null = null;
  loaded = true;
  private shot: Bullet | null = null;
  private shots = 0;

  override control(cmd: number): number {
    return this.loaded ? cmd : cmd & ~BTN.fire;
  }

  /** Everything that would make it more than one bullet goes, and damage makes up for it. */
  override adjust(build: Build): Build {
    const { damage, range, radius } = TWIST.oneBullet;
    return {
      ...build, damage: build.damage * damage, power: build.power * damage, range: build.range * range, pierces: true,
      pierceGain: Math.max(0, build.pierceGain), bulletRadius: Math.max(radius, build.bulletRadius),
      fan: 1, hostileFan: 1, rearScale: 0, sideScale: 0, retargets: false,
      combos: without(build, 'railgun', 'storm', 'boomerang', 'pinball'),
    };
  }

  override step(): void {
    const { game } = this;
    const p = game.player;
    if (this.loaded && p.shots > this.shots) {
      this.loaded = false;
      this.shot = game.bullets.filter((b) => !b.hostile && !b.blade && !b.thrown && b.build === p.build).at(-1) ?? null;
      if (!this.shot) this.drop(p.x + cosAim(p.aim) * 30, p.y + sinAim(p.aim) * 30);
    }
    this.shots = p.shots;
    if (this.shot && !game.bullets.includes(this.shot)) {
      this.drop(this.shot.x, this.shot.y);
      this.shot = null;
    }
    // Moving walls push it along.
    if (this.loose && !this.loose.taken) this.drop(this.loose.x, this.loose.y);
    if (!this.loose || this.loose.taken) return;
    if (!touching(p.x, p.y, PLAYER.radius, this.loose.x, this.loose.y, TWIST.oneBullet.pickUp)) return;
    this.loose = null;
    this.loaded = true;
    p.fireCooldown = 0;
    game.events.push({ type: 'caught', x: p.x, y: p.y });
  }

  private drop(x: number, y: number): void {
    const { x0, y0, x1, y1 } = this.game.field;
    const hole = this.game.twists.find((t) => t instanceof BlackHole);
    const away = hole ? hole.ring + TWIST.oneBullet.fromHole : 0;
    // A black hole spits it out again: inside the ring, fetching it would cost a heart.
    if (hole && touching(x, y, 0, hole.x, hole.y, away)) {
      const a = aimAlong(x - hole.x || 1, y - hole.y);
      x = hole.x + cosAim(a) * (away + 1);
      y = hole.y + sinAim(a) * (away + 1);
    }
    this.loose = { x: clamp(x, x0 + 30, x1 - 30), y: clamp(y, y0 + 30, y1 - 30), taken: false };
  }

  override loot(): { x: number; y: number } | null {
    return this.loose && !this.loose.taken ? this.loose : null;
  }
  override carried(g: Ghost): void {
    if (g.npc?.carrying === 'bullet') this.loose = { x: g.x, y: g.y, taken: true };
  }
  override lost(g: Ghost): void {
    if (g.npc?.carrying === 'bullet') this.drop(g.x, g.y);
  }
  override state(): number[] {
    return [this.loaded ? 1 : 0, this.loose?.x ?? -1, this.loose?.y ?? -1, this.loose?.taken ? 1 : 0];
  }
}

export class FrozenTime extends Twist {
  readonly id: TwistId = 'frozen';
  override begin(): void {
    this.game.laws.hostilePace *= TWIST.frozen.pace;
  }
  override stops(cmd: number): boolean {
    const p = this.game.player;
    const x = (cmd & BTN.right ? 1 : 0) - (cmd & BTN.left ? 1 : 0);
    const y = (cmd & BTN.down ? 1 : 0) - (cmd & BTN.up ? 1 : 0);
    return x === 0 && y === 0 && p.dashTicks === 0 && (cmd & BTN.dash) === 0;
  }
}

export class HotCore extends Twist {
  readonly id: TwistId = 'hotCore';
  /** 'gone' after it blew up, until you get a new one. */
  phase: 'held' | 'out' | 'back' | 'gone' = 'held';
  x = 0;
  y = 0;
  fuse: number = TWIST.hotCore.fuse;
  fuseFrom: number = TWIST.hotCore.fuse;
  private aim = 0;
  private flown = 0;
  private wait = 0;
  private hits: (Ghost | Core)[] = [];
  private throwing = false;

  override control(cmd: number): number {
    this.throwing = (cmd & BTN.fire) !== 0;
    return cmd & ~BTN.fire;
  }

  override step(): void {
    const { game } = this;
    const { fuse, perThrow, least, speed, out, back, catch: reach } = TWIST.hotCore;
    const p = game.player;
    if (this.phase === 'gone') {
      this.wait -= game.rate;
      if (this.wait > 0) return;
      this.phase = 'held';
      this.fuse = this.fuseFrom = fuse;
    }
    if (this.phase === 'held') {
      this.x = p.x + cosAim(p.aim) * 24;
      this.y = p.y + sinAim(p.aim) * 24;
      if (this.throwing) {
        this.phase = 'out';
        this.aim = p.aim;
        this.flown = 0;
        this.hits = [];
        this.fuseFrom = Math.max(least, this.fuseFrom - perThrow);
        this.fuse = Math.min(this.fuse, this.fuseFrom);
        game.events.push({ type: 'shot', x: this.x, y: this.y, aim: p.aim, hostile: false });
      }
    } else {
      if (this.phase === 'back') this.aim = aimAlong(p.x - this.x, p.y - this.y);
      this.x += cosAim(this.aim) * speed;
      this.y += sinAim(this.aim) * speed;
      this.flown += speed;
      const { x0, y0, x1, y1 } = game.field;
      const [x, y] = [clamp(this.x, x0, x1), clamp(this.y, y0, y1)];
      if (this.phase === 'out' && (this.flown >= out * (p.build.range / BULLET.range) || x !== this.x || y !== this.y)) {
        this.phase = 'back';
        this.hits = [];
      }
      [this.x, this.y] = [x, y];
      this.smash();
      if (this.phase === 'back' && touching(this.x, this.y, reach, p.x, p.y, PLAYER.radius)) {
        this.phase = 'held';
        game.events.push({ type: 'caught', x: p.x, y: p.y });
      }
    }
    this.fuse -= game.rate;
    if (this.fuse > 0) return;
    this.phase = 'gone';
    this.wait = back;
    const { blast } = TWIST.hotCore;
    game.events.push({ type: 'explosion', x: this.x, y: this.y, radius: blast, hostile: true });
    if (p.invuln === 0 && touching(this.x, this.y, blast, p.x, p.y, 0)) game.hurtPlayer('hotCore', 0);
  }

  private smash(): void {
    const { game } = this;
    const { radius, damage: times } = TWIST.hotCore;
    const damage = game.player.build.damage * game.player.build.fan * times;
    const fresh = (o: Ghost | Core, r: number) => !this.hits.includes(o) && touching(this.x, this.y, radius, o.x, o.y, r);
    const hit = (o: Ghost | Core) => {
      this.hits.push(o);
      this.fuse = this.fuseFrom;
    };
    for (const g of [...game.ghosts]) {
      if (!game.canHurt(g) || !fresh(g, g.radius)) continue;
      if (blocksFront(g, this.aim)) {
        // Off the shield and back to you.
        game.events.push({ type: 'blocked', x: this.x, y: this.y });
        wearShield(game, g, damage);
        this.phase = 'back';
        this.hits.push(g);
        continue;
      }
      hit(g);
      game.damageGhost(g, damage);
    }
    for (const c of [...game.cores]) {
      if (!fresh(c, CORE.radius)) continue;
      hit(c);
      game.damageCore(c, damage);
    }
  }

  override state(): number[] {
    return [this.phase.length, this.x, this.y, this.fuse, this.fuseFrom, this.aim, this.flown, this.wait, this.hits.length];
  }
}

export class NoGuns extends Twist {
  readonly id: TwistId = 'noGuns';
  private hits: (Ghost | Core)[] = [];

  /** Fire is a second dash button, one that goes where you aim. */
  override control(cmd: number): number {
    if (!(cmd & BTN.fire)) return cmd;
    const quiet = cmd & ~BTN.fire;
    if (this.game.player.dashCooldown > 1) return quiet;
    return (quiet & ~(BTN.up | BTN.down | BTN.left | BTN.right)) | BTN.dash;
  }

  override step(): void {
    const { game } = this;
    const { damage, reach, refill, safe, spikes, knock } = TWIST.noGuns;
    const p = game.player;
    const dashing = p.dashTicks > 0 || game.dashed;
    if (p.dashCooldown === PLAYER.dashCooldown) this.hits = [];
    const power = p.build.damage * p.build.fan * damage;
    const landed = () => {
      p.dashCooldown = Math.min(p.dashCooldown, refill);
      p.invuln = Math.max(p.invuln, safe);
    };
    if (dashing) {
      const way = aimAlong(p.dashX, p.dashY);
      for (const g of [...game.ghosts]) {
        if (!game.canHurt(g) || this.hits.includes(g)) continue;
        if (!touching(p.x, p.y, PLAYER.radius + reach, g.x, g.y, g.radius)) continue;
        this.hits.push(g);
        if (blocksFront(g, way)) {
          game.events.push({ type: 'blocked', x: g.x, y: g.y });
          wearShield(game, g, power);
          continue;
        }
        landed();
        game.damageGhost(g, power);
      }
    }
    for (const c of [...game.cores]) {
      if (this.hits.includes(c) || !touching(p.x, p.y, PLAYER.radius, c.x, c.y, spikes)) continue;
      const side = aimAlong(p.x - c.x, p.y - c.y);
      const off = Math.abs(((side - gapAim(c, game.tick) + AIM_STEPS / 2) & (AIM_STEPS - 1)) - AIM_STEPS / 2);
      if (off <= TWIST.noGuns.gap / 2) {
        if (!dashing) continue;
        this.hits.push(c);
        landed();
        game.damageCore(c, 999);
        continue;
      }
      // Spikes hurt even in a dash. Only what is left of an earlier hit protects you.
      p.dashTicks = 0;
      p.pushX = cosAim(side) * knock;
      p.pushY = sinAim(side) * knock;
      if (p.invuln <= 1) game.hurtPlayer('spikes', 0);
    }
  }

  override state(): number[] {
    return [this.hits.length];
  }
}

export class Twins extends Twist {
  readonly id: TwistId = 'twins';
  private next: 0 | 1 = 0;
  override begin(): void {
    this.game.addTwin();
  }
  override dress(core: Core): void {
    // As many of each as possible, so neither ship runs out of work.
    const yours = this.game.cores.filter((c) => c !== core && c.team === 0).length;
    const theirs = this.game.cores.filter((c) => c !== core && c.team === 1).length;
    this.next = yours === theirs ? (this.next === 0 ? 1 : 0) : yours < theirs ? 0 : 1;
    core.team = this.next;
  }
  /** On the line where they meet, two mirrored ships would sit on top of each other. */
  override avoids(x: number): boolean {
    return dist2(x, 0, ARENA.w / 2, 0) < 100 * 100;
  }
  override state(): number[] {
    return [this.next];
  }
}

export class Hunted extends Twist {
  readonly id: TwistId = 'hunted';
  private readonly mines = new Minefield(this.game, TWIST.hunted.mines);
  private laid = false;
  override step(): void {
    if (!this.laid) {
      this.laid = true;
      this.mines.begin();
    }
    this.mines.step();
  }
  override smashed(): void {
    this.game.hunted++;
  }
  override killed(g: Ghost): void {
    if (g.role === 'self') this.game.hunted += 2;
  }
  override state(): number[] {
    return [this.mines.state];
  }
}
