import { TICK_RATE } from '../config/balance';
import type { Renderer } from '../render/renderer';
import { Game } from '../sim/game';
import { botCommand } from './pilot';

const TICK = 1 / TICK_RATE;
/** Its first rounds are played out of sight, so that there are ghosts from the start. */
const FIRST_ROUND = 4;
/** Milliseconds of each picture that may go into that. */
const BUDGET = 4;
const FADE_SECONDS = 0.9;
/** The pilot never misses, so its ghosts can only be broken one by one: ticks until the first, and between two. */
const SAFE = { first: 420, each: 240 } as const;

/** A computer player and its own ghosts, fighting behind the title. Nothing in it counts for anything. */
export class TitleFight {
  private game = this.fresh();
  private owed = 0;
  private shown = 0;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private readonly renderer: Renderer) {}

  private fresh(): Game {
    return new Game(Math.floor(Math.random() * 2 ** 32), 'medium', 'classic');
  }

  /** Begins a picture of its own: something else was on screen in the meantime. */
  enter(): void {
    this.shown = 0;
    this.owed = 0;
    this.renderer.reset(this.game);
    this.renderer.show = 0;
  }

  frame(dt: number): void {
    const { renderer } = this;
    if (this.calm.matches) {
      renderer.idle(dt);
      return;
    }
    const until = performance.now() + BUDGET;
    while (this.game.round < FIRST_ROUND && performance.now() < until) {
      for (let i = 0; i < 20; i++) this.step();
      if (this.game.round >= FIRST_ROUND) this.enter();
    }
    if (this.game.round < FIRST_ROUND) {
      renderer.idle(dt);
      return;
    }
    this.owed += dt;
    while (this.owed >= TICK) {
      this.owed -= TICK;
      const { game } = this;
      renderer.capture(game);
      this.step();
      if (this.game !== game || game.tick === 0) {
        this.enter();
        if (this.game.round < FIRST_ROUND) return;
        break;
      }
      renderer.onEvents(game, game.events);
    }
    this.shown = Math.min(1, this.shown + dt / FADE_SECONDS);
    renderer.show = this.shown;
    renderer.draw(this.game, this.owed / TICK, dt);
  }

  private step(): void {
    const { game } = this;
    if (game.status === 'playing') {
      game.ghosts.forEach((g, i) => {
        if (g.role === 'ghost' && g.alive && game.tick < SAFE.first + i * SAFE.each) g.hp = g.maxHp;
      });
      game.step(botCommand(game));
    }
    else if (game.status === 'roundOver') game.nextRound(game.offers[0] ?? null, game.mustErase ? game.tracks[0]!.round : null);
    else this.game = this.fresh();
  }
}
