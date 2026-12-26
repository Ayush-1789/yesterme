import { GRAB } from '../config/grab';
import { TRACK_THROW } from '../replay/track';
import { BTN } from './command';
import type { Game } from './game';
import { AIM_STEPS, touching } from './math';

/**
 * Press to reach out for a moment, and whatever is shot at you while you do is yours. Let go to
 * throw it where you aim. While you hold on to something you cannot shoot.
 */
export class Hands {
  /** Ticks left of reaching out, and until you can do so again. */
  open = 0;
  rest = 0;
  /** Bullets you hold, by who fired them, and how long you can hold on. */
  held: number[] = [];
  left = 0;
  private aim = 0;
  private pressed = false;

  constructor(private readonly game: Game) {}

  get holding(): boolean {
    return this.held.length > 0;
  }

  begin(): void {
    this.open = this.rest = this.left = 0;
    this.held = [];
    // Whoever still holds the button has to press it again.
    this.pressed = true;
  }

  step(cmd: number): void {
    const { game } = this;
    const { player: p, ownRate } = game;
    const down = (cmd & BTN.grab) !== 0;
    const press = down && !this.pressed;
    this.pressed = down;
    if (this.rest > 0) this.rest -= ownRate;
    if (press && this.open <= 0 && !this.holding && this.rest <= 0) {
      this.open = GRAB.open;
      this.aim = p.aim;
      game.events.push({ type: 'reach', x: p.x, y: p.y });
    }
    if (down) this.aim = p.aim;
    if (this.open > 0) this.reach();
    if (!this.holding) return;
    this.left -= ownRate;
    if (!down || this.left <= 0) this.throw();
  }

  private reach(): void {
    const { game } = this;
    const { x, y } = game.player;
    game.bullets = game.bullets.filter((b) => {
      if (!b.hostile || b.blade || this.held.length >= GRAB.most || !touching(b.x, b.y, b.radius, x, y, GRAB.radius)) return true;
      if (!this.holding) this.left = GRAB.hold;
      this.held.push(b.owner);
      game.events.push({ type: 'caughtBullet', x: b.x, y: b.y });
      // As close a call as any.
      if (b.nearMiss !== 'counted') game.onNearMiss(b);
      return false;
    });
    this.open -= game.ownRate;
    if (this.open <= 0 && !this.holding) this.rest = GRAB.miss;
  }

  private throw(): void {
    const { game } = this;
    const { player: p } = game;
    const { shots, damage, bullet: radius, range, pace, spread, rest } = GRAB;
    const n = this.held.length;
    for (let i = 0; i < n; i++) {
      game.addBullet(p.x, p.y, (this.aim + Math.round((i - (n - 1) / 2) * spread)) & (AIM_STEPS - 1), {
        hostile: false, owner: 0, damage: Math.max(damage, p.build.power * shots), radius, range, pace, thrown: true,
      });
    }
    game.events.push({ type: 'thrown', x: p.x, y: p.y });
    game.path.flags[game.tick]! |= TRACK_THROW;
    this.held = [];
    this.open = 0;
    this.rest = rest;
  }

  /** Everything that could make two runs differ. */
  state(): number[] {
    return [this.open, this.rest, this.left, this.held.length, this.aim, this.pressed ? 1 : 0];
  }
}
