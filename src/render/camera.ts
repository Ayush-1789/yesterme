import type { Application, Graphics } from 'pixi.js';
import { ARENA } from '../config/balance';

export interface Point {
  x: number;
  y: number;
}

/** How fast the view catches up after a leap, per second. */
const FOLLOW = 12;
/** Arrows at the edge of the view: how far in from it, and how big. Arena pixels. */
const ARROW = { inset: 16, size: 11, beyond: 12 } as const;

/**
 * Fills the screen with the arena, whatever its shape. The arena itself is the same for everybody,
 * so what does not fit is cut off, and the view slides towards you to show it: with your ship at
 * the top wall you see the top wall.
 */
export class Camera {
  /** What you see of the arena, in arena pixels. */
  readonly view = { x: 0, y: 0, w: ARENA.w as number, h: ARENA.h as number };
  /** Screen pixels for each arena pixel. */
  scale = 1;
  private host: HTMLElement | null = null;

  /** Keeps the canvas as big as the element it is in. */
  attach(app: Application, host: HTMLElement): void {
    this.host = host;
    const fit = () => {
      const width = host.clientWidth || ARENA.w;
      const height = host.clientHeight || ARENA.h;
      app.renderer.resolution = Math.min(devicePixelRatio || 1, 2);
      app.renderer.resize(width, height);
      this.resize(width, height);
    };
    new ResizeObserver(fit).observe(host);
    fit();
  }

  resize(width: number, height: number): void {
    this.scale = Math.max(width / ARENA.w, height / ARENA.h);
    this.view.w = width / this.scale;
    this.view.h = height / this.scale;
    this.follow({ x: this.view.x + this.view.w / 2, y: this.view.y + this.view.h / 2 });
  }

  /** dt: seconds since the last frame. Without it the view is there at once. */
  follow(at: Point, dt = Infinity): void {
    const { view } = this;
    const near = 1 - Math.exp(-dt * FOLLOW);
    const slide = (now: number, to: number, seen: number, all: number) => {
      const spare = Math.max(0, all - seen);
      const goal = spare * Math.min(1, Math.max(0, to / all));
      return Math.min(spare, Math.max(0, now + (goal - now) * near));
    };
    view.x = slide(view.x, at.x, view.w, ARENA.w);
    view.y = slide(view.y, at.y, view.h, ARENA.h);
  }

  /** Points the stage at what the camera sees. */
  apply({ stage }: Application): void {
    stage.scale.set(this.scale);
    stage.position.set(-this.view.x * this.scale, -this.view.y * this.scale);
  }

  /** From a place on the page to one in the arena. */
  toArena(clientX: number, clientY: number): Point {
    const box = this.host!.getBoundingClientRect();
    return { x: this.view.x + (clientX - box.left) / this.scale, y: this.view.y + (clientY - box.top) / this.scale };
  }

  /** From a place in the arena to one on the page. */
  toPage({ x, y }: Point): Point {
    const box = this.host!.getBoundingClientRect();
    return { x: box.left + (x - this.view.x) * this.scale, y: box.top + (y - this.view.y) * this.scale };
  }

  /** An arrow at the edge of the view towards something past it. */
  pointAt(over: Graphics, { x, y }: Point, color: number): void {
    const { view } = this;
    const { inset, size, beyond } = ARROW;
    const [right, bottom] = [view.x + view.w, view.y + view.h];
    if (x > view.x - beyond && x < right + beyond && y > view.y - beyond && y < bottom + beyond) return;
    const px = Math.min(right - inset, Math.max(view.x + inset, x));
    const py = Math.min(bottom - inset, Math.max(view.y + inset, y));
    const a = Math.atan2(y - py, x - px);
    const corner = (turn: number, far: number) => [px + Math.cos(a + turn) * far, py + Math.sin(a + turn) * far] as const;
    over.poly([...corner(0, size), ...corner(2.4, size), ...corner(-2.4, size)]).fill({ color, alpha: 0.85 });
  }
}
