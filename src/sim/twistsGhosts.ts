import { ARENA, BULLET, GHOST, PLAYER, ROUND } from '../config/balance';
import { OWNER } from '../config/enemies';
import { TWIST, type TwistId } from '../config/twists';
import { TRACK_BEAM, TRACK_DASHING, TRACK_FIRED } from '../replay/track';
import { buildOf } from './build';
import type { Ghost } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim, turnAim } from './math';
import { Twist } from './twist';

export class Mirror extends Twist {
  readonly id: TwistId = 'mirror';
  ghost: Ghost | null = null;
  private wait: number = TWIST.mirror.first;

  override step(): void {
    const { game } = this;
    if (game.stopped) return;
    const p = game.player;
    const at = game.tick;
    const [x, y] = [ARENA.w - p.x, ARENA.h - p.y];
    if (!this.ghost?.alive) {
      this.ghost = null;
      this.wait -= game.rate;
      // Never on top of you: in the middle the two of you are in the same place.
      if (this.wait > 0 || dist2(x, y, p.x, p.y) < TWIST.mirror.clear * TWIST.mirror.clear) return;
      this.ghost = game.createGhost('double', null, GHOST.radius, TWIST.mirror.hp + game.round);
      this.ghost.round = OWNER.mirror;
      game.ghosts.push(this.ghost);
      game.events.push({ type: 'arrived', x, y, round: OWNER.mirror });
    }
    const g = this.ghost;
    const flags = game.path.flags[at]!;
    Object.assign(g, {
      vx: x - g.x, vy: y - g.y, x, y, aim: game.lured(g, (p.aim + AIM_STEPS / 2) & (AIM_STEPS - 1)), build: p.build,
      dashing: (flags & TRACK_DASHING) !== 0,
    });
    game.act(flags, g, g.round);
  }

  override killed(g: Ghost): void {
    if (g === this.ghost) this.wait = TWIST.mirror.back;
  }
  override state(): number[] {
    return [this.wait];
  }
}

/** A bullet on its way back to the ghost that once fired it. */
interface Return {
  /** Ghost time at which it sets off. */
  at: number;
  x: number;
  y: number;
  aim: number;
  distance: number;
  owner: number;
}

export class Rewind extends Twist {
  readonly id: TwistId = 'rewind';
  /** Soonest first. */
  private returns: Return[] = [];
  /** About to set off: shown as growing dots. */
  get soon(): Return[] {
    return this.returns.filter((r) => r.at - this.game.ghostTime < TWIST.rewind.warn);
  }

  override begin(): void {
    const { game } = this;
    game.laws.backwards = true;
    if (game.boss) return; // there it is up to the boss when they fly their rounds
    const speed = game.bulletSpeed(true);
    for (const g of game.ghosts) {
      const t = g.track;
      if (!t || g.ally > 0) continue;
      const { build } = g;
      // Beams cannot fly back, so theirs are bullets here.
      const shots = build.weapon === 'beam' ? TRACK_FIRED | TRACK_BEAM : TRACK_FIRED;
      const spread = game.spreadOf(build, true);
      for (let i = 0; i < ROUND.ticks; i++) {
        if (!(t.flags[i]! & shots)) continue;
        for (let n = 0; n < build.hostileFan; n++) {
          const aim = (t.aim[i]! + Math.round((n - (build.hostileFan - 1) / 2) * spread)) & (AIM_STEPS - 1);
          const [dx, dy] = [cosAim(aim), sinAim(aim)];
          const [x, y] = [t.x[i]!, t.y[i]!];
          // It ended where its range did, or at a wall.
          const wallX = dx > 0 ? (ARENA.w - x) / dx : dx < 0 ? -x / dx : ARENA.w * 2;
          const wallY = dy > 0 ? (ARENA.h - y) / dy : dy < 0 ? -y / dy : ARENA.w * 2;
          const distance = Math.min(build.range, wallX, wallY) - 2;
          if (distance < BULLET.muzzle * 3) continue;
          this.returns.push({
            at: ROUND.ticks - 1 - i - distance / speed, x: x + dx * distance, y: y + dy * distance,
            aim: (aim + AIM_STEPS / 2) & (AIM_STEPS - 1), distance, owner: g.round,
          });
        }
      }
    }
    this.returns = this.returns.filter((r) => r.at >= TWIST.rewind.warn).sort((a, b) => a.at - b.at);
  }

  override step(): void {
    const { game } = this;
    while (this.returns[0] && this.returns[0].at <= game.ghostTime) {
      const r = this.returns.shift()!;
      // Bullets start a little ahead of where they are fired.
      game.addBullet(r.x - cosAim(r.aim) * BULLET.muzzle, r.y - sinAim(r.aim) * BULLET.muzzle, r.aim, {
        hostile: true, owner: r.owner, range: r.distance,
      });
    }
  }

  override killed(g: Ghost): void {
    this.returns = this.returns.filter((r) => r.owner !== g.round);
  }
  override state(): number[] {
    return [this.returns.length];
  }
}

export class Swap extends Twist {
  readonly id: TwistId = 'swap';
  /** Where the others are about to fire, and in how many ticks. */
  volleys: { x: number; y: number; left: number }[] = [];
  override begin(): void {
    this.game.laws.swaps = true;
  }
  override killed(): void {
    const { x, y } = this.game.player;
    this.volleys.push({ x, y, left: TWIST.swap.after });
  }
  override step(): void {
    const { game } = this;
    this.volleys = this.volleys.filter((v) => {
      v.left -= game.rate;
      if (v.left > 0) return true;
      for (const g of game.ghosts) {
        if (!g.alive || g.role !== 'ghost' || g.ally > 0) continue;
        const aim = aimAlong(v.x - g.x, v.y - g.y);
        game.addBullet(g.x, g.y, aim, { hostile: true, owner: g.round, range: ARENA.w * 1.2 });
        game.events.push({ type: 'shot', x: g.x, y: g.y, aim, hostile: true });
      }
      return false;
    });
  }
  override state(): number[] {
    return this.volleys.flatMap((v) => [v.x, v.y, v.left]);
  }
}

export class Echo extends Twist {
  readonly id: TwistId = 'echo';
  private ghost: Ghost | null = null;
  private time = 0;
  private seen = -1;

  override begin(): void {
    this.game.laws.rival = OWNER.echo;
  }
  override step(): void {
    const { game } = this;
    if (game.tick < TWIST.echo.delay) return;
    if (!this.ghost) {
      this.ghost = game.createGhost('double', null, PLAYER.radius, 1);
      Object.assign(this.ghost, { round: OWNER.echo, shielded: true });
      game.ghosts.push(this.ghost);
      game.events.push({ type: 'arrived', x: game.path.x[0]!, y: game.path.y[0]!, round: OWNER.echo });
    }
    const g = this.ghost;
    const t = game.path;
    const at = Math.floor(this.time);
    const [x, y] = [t.x[at]!, t.y[at]!];
    const flags = t.flags[at]!;
    Object.assign(g, {
      vx: x - g.x, vy: y - g.y, x, y, aim: game.lured(g, t.aim[at]!), build: game.player.build, dashing: (flags & TRACK_DASHING) !== 0,
    });
    if (at !== this.seen) game.act(flags, g, OWNER.echo);
    this.seen = at;
    this.time += game.rate;
  }
  override state(): number[] {
    return [this.time];
  }
}

export class Reversal extends Twist {
  readonly id: TwistId = 'reversal';
  ghost: Ghost | null = null;
  private wait = 0;
  private cooldown = 60;
  private clock = 0;

  override begin(): void {
    const { game } = this;
    const track = game.tracks[game.tracks.length - 1];
    game.ghosts = [];
    game.laws.reversed = true;
    game.laws.rival = track?.round ?? 1;
    this.arrive(ARENA.w * 0.75, ARENA.h * 0.5);
  }

  private arrive(x: number, y: number): void {
    const { game } = this;
    const { hp, hpPerRound } = TWIST.reversal;
    const g = game.createGhost('double', null, GHOST.radius, hp + hpPerRound * game.round);
    const track = game.tracks[game.tracks.length - 1];
    const build = buildOf(track?.upgrades ?? [], game.model.id);
    Object.assign(g, { round: game.laws.rival, x, y, build, guard: build.shield });
    game.ghosts.push(g);
    this.ghost = g;
  }

  /** Plays the way you do: flies to the nearest core, shoots it, and shoots you when you get close. */
  override step(): void {
    const { game } = this;
    const { speed, every, near, reach, seesYou, turn, attends, toYou } = TWIST.reversal;
    const { rate } = game;
    if (!this.ghost?.alive) {
      this.ghost = null;
      this.wait -= rate;
      if (this.wait > 0) return;
      const [x, y] = game.safestSpawn([game.player]);
      this.arrive(x, y);
      game.events.push({ type: 'arrived', x, y, round: game.laws.rival });
    }
    const g = this.ghost!;
    this.clock += rate;
    this.cooldown -= rate;
    const p = game.nearestBody(g.x, g.y);
    const [fromX, fromY] = [g.x, g.y];
    const angry = this.clock % attends < toYou && dist2(g.x, g.y, p.x, p.y) < seesYou * seesYou;
    let goal: { x: number; y: number } = p;
    if (!angry) {
      let best = Infinity;
      for (const c of game.cores) {
        const d = dist2(g.x, g.y, c.x, c.y);
        if (d < best) [best, goal] = [d, c];
      }
    }
    const d = dist2(g.x, g.y, goal.x, goal.y);
    const to = aimAlong(goal.x - g.x, goal.y - g.y);
    g.aim = turnAim(g.aim, to, Math.ceil(turn * rate));
    const way = angry || d < near * near ? to + AIM_STEPS / 4 : to;
    const m = g.radius + 4;
    g.x = clamp(g.x + cosAim(way) * speed * rate + g.pushX, m, ARENA.w - m);
    g.y = clamp(g.y + sinAim(way) * speed * rate + g.pushY, m, ARENA.h - m);
    g.pushX *= 0.85;
    g.pushY *= 0.85;
    g.vx = g.x - fromX;
    g.vy = g.y - fromY;
    if (this.cooldown > 0 || d > reach * reach || turnAim(g.aim, to, 20) !== to) return;
    this.cooldown = every / (1 + g.build.fireBonus);
    game.shoot(g, g.round);
  }

  override killed(g: Ghost): void {
    if (g === this.ghost) this.wait = TWIST.reversal.back;
  }
  override state(): number[] {
    return [this.wait, this.cooldown, this.clock];
  }
}
