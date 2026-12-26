import { ARENA, BULLET, PLAYER } from '../config/balance';
import { DUEL } from '../config/duel';
import { BTN, commandAim } from './command';
import { clamp, cosAim, dist2, sinAim, touching } from './math';

export interface Fighter {
  x: number;
  y: number;
  /** Where it was a tick ago, for drawing in between. */
  fromX: number;
  fromY: number;
  aim: number;
  health: number;
  /** Ticks since it was last hit. */
  unhurt: number;
  fireCooldown: number;
  dashTicks: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
  /** Ticks it cannot be hurt. */
  safe: number;
  /** Ticks until it is back. 0: it is in the fight. */
  down: number;
  wins: number;
}

export interface Shot {
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  left: number;
}

export interface DuelEvent {
  type: 'shot' | 'dash' | 'hit' | 'down' | 'back';
  /** Whose ship it is about. */
  seat: number;
  x: number;
  y: number;
}

const DIAGONAL = 0.7071067811865476;

/**
 * A fight between ships that friends steer. Deterministic, like the rest of sim/: phones only
 * swap inputs, and both work out the same fight.
 */
export class Duel {
  tick = 0;
  fighters: Fighter[];
  shots: Shot[] = [];
  /** What happened in the last step. */
  events: DuelEvent[] = [];

  constructor(players = 2) {
    this.fighters = Array.from({ length: players }, (_, i) => {
      const [x, y] = DUEL.starts[i]!;
      return {
        x, y, fromX: x, fromY: y, aim: x < ARENA.w / 2 ? 0 : 512, health: DUEL.health, unhurt: 0, fireCooldown: 0,
        dashTicks: 0, dashCooldown: 0, dashX: 0, dashY: 0, safe: DUEL.safeTicks, down: 0, wins: 0,
      };
    });
  }

  copy(): Duel {
    const other = new Duel(0);
    other.tick = this.tick;
    other.fighters = this.fighters.map((f) => ({ ...f }));
    other.shots = this.shots.map((s) => ({ ...s }));
    return other;
  }

  step(commands: readonly number[]): void {
    this.tick++;
    this.events = [];
    this.fighters.forEach((f, seat) => this.steer(f, seat, commands[seat] ?? 0));
    this.fly();
  }

  /** One number for the whole state, to notice if two phones ever disagree. */
  hash(): number {
    const numbers = [
      this.tick, ...this.fighters.flatMap((f) => Object.values(f) as number[]),
      ...this.shots.flatMap((s) => [s.owner, s.x, s.y, s.vx, s.vy, s.left]),
    ];
    let h = 0x811c9dc5;
    for (const word of new Uint32Array(new Float64Array(numbers).buffer)) h = Math.imul(h ^ word, 0x01000193);
    return h >>> 0;
  }

  private steer(f: Fighter, seat: number, cmd: number): void {
    f.fromX = f.x;
    f.fromY = f.y;
    f.aim = commandAim(cmd);
    if (f.down > 0) {
      if (--f.down === 0) this.comeBack(f, seat);
      return;
    }
    if (f.safe > 0) f.safe--;
    if (f.fireCooldown > 0) f.fireCooldown--;
    if (f.dashCooldown > 0) f.dashCooldown--;
    if (++f.unhurt > DUEL.healAfter) f.health = Math.min(DUEL.health, f.health + DUEL.heal);

    let mx = (cmd & BTN.right ? 1 : 0) - (cmd & BTN.left ? 1 : 0);
    let my = (cmd & BTN.down ? 1 : 0) - (cmd & BTN.up ? 1 : 0);
    if (mx && my) {
      mx *= DIAGONAL;
      my *= DIAGONAL;
    }
    if (cmd & BTN.dash && f.dashCooldown === 0) {
      const still = mx === 0 && my === 0;
      f.dashX = still ? cosAim(f.aim) : mx;
      f.dashY = still ? sinAim(f.aim) : my;
      f.dashTicks = PLAYER.dashTicks;
      f.dashCooldown = PLAYER.dashCooldown;
      this.events.push({ type: 'dash', seat, x: f.x, y: f.y });
    }
    if (f.dashTicks > 0) {
      f.dashTicks--;
      f.x += f.dashX * PLAYER.dashSpeed;
      f.y += f.dashY * PLAYER.dashSpeed;
      f.safe = Math.max(f.safe, 1);
    } else {
      f.x += mx * PLAYER.speed;
      f.y += my * PLAYER.speed;
    }
    f.x = clamp(f.x, PLAYER.radius, ARENA.w - PLAYER.radius);
    f.y = clamp(f.y, PLAYER.radius, ARENA.h - PLAYER.radius);

    if (cmd & BTN.fire && f.fireCooldown === 0) {
      f.fireCooldown = BULLET.cooldown;
      const [cos, sin] = [cosAim(f.aim), sinAim(f.aim)];
      const x = f.x + cos * BULLET.muzzle;
      const y = f.y + sin * BULLET.muzzle;
      this.shots.push({ owner: seat, x, y, vx: cos * BULLET.speed, vy: sin * BULLET.speed, left: BULLET.range });
      this.events.push({ type: 'shot', seat, x, y });
    }
  }

  private fly(): void {
    this.shots = this.shots.filter((s) => {
      s.x += s.vx;
      s.y += s.vy;
      s.left -= BULLET.speed;
      if (s.left <= 0 || s.x < 0 || s.y < 0 || s.x > ARENA.w || s.y > ARENA.h) return false;
      const seat = this.fighters.findIndex((f, i) => i !== s.owner && f.down === 0 && f.safe === 0
        && touching(s.x, s.y, BULLET.radius, f.x, f.y, PLAYER.radius));
      if (seat < 0) return true;
      this.hurt(seat, s);
      return false;
    });
  }

  private hurt(seat: number, by: Shot): void {
    const f = this.fighters[seat]!;
    f.health -= DUEL.bulletDamage;
    f.unhurt = 0;
    this.events.push({ type: 'hit', seat, x: by.x, y: by.y });
    if (f.health > 0) return;
    f.health = 0;
    f.down = DUEL.downTicks;
    f.dashTicks = 0;
    this.fighters[by.owner]!.wins++;
    this.events.push({ type: 'down', seat, x: f.x, y: f.y });
  }

  /** As far as possible from everyone else. */
  private comeBack(f: Fighter, seat: number): void {
    const others = this.fighters.filter((o) => o !== f);
    const room = ([x, y]: readonly [number, number]) => Math.min(...others.map((o) => dist2(x, y, o.x, o.y)));
    const [x, y] = [...DUEL.starts].sort((a, b) => room(b) - room(a))[0]!;
    f.x = f.fromX = x;
    f.y = f.fromY = y;
    f.health = DUEL.health;
    f.safe = DUEL.safeTicks;
    f.fireCooldown = 0;
    f.dashCooldown = 0;
    this.events.push({ type: 'back', seat, x, y });
  }
}
