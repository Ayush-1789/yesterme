import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { ARENA } from '../config/balance';

const CELL = 80;
/** How finely the lines of the grid can bend. */
const BEND = 40;
const LINE = 0x24304f;
const STARS = 55;
const MOST_WAVES = 8;
/** Pixels a wave travels in a second, and how wide its crest is. */
const PACE = 620;
const CREST = 85;
/**
 * What drifts behind the arena, the same in every round. Blue and teal only: a red or orange
 * glow for bosses and arenas would mix with the blue into pink and purple.
 */
const GLOWS = [
  { color: 0x1c6ed8, x: 0.22, y: 0.3, size: 5.2, alpha: 0.09 },
  { color: 0x1fa3b8, x: 0.8, y: 0.72, size: 5.6, alpha: 0.055 },
] as const;

/** How bright a crest must be to be lit this much. */
const CREST_LIGHT = [{ from: 0.06, alpha: 0.07 }, { from: 0.2, alpha: 0.16 }, { from: 0.45, alpha: 0.28 }] as const;

interface Wave {
  x: number; y: number;
  /** How far it pushes the grid, in pixels. */
  push: number;
  age: number; lasts: number;
}

/** Where a point of the grid is while waves pass through it. bright: how close it is to a crest, 0 to 1. */
export function bend(x: number, y: number, waves: readonly Wave[]): { x: number; y: number; bright: number } {
  let [toX, toY, bright] = [x, y, 0];
  for (const w of waves) {
    const [dx, dy] = [x - w.x, y - w.y];
    const d = Math.hypot(dx, dy);
    const off = (d - w.age * PACE) / CREST;
    if (d < 1 || Math.abs(off) > 2.5) continue;
    const near = Math.exp(-off * off) * (1 - w.age / w.lasts);
    toX += (dx / d) * w.push * near;
    toY += (dy / d) * w.push * near;
    bright = Math.max(bright, near * Math.min(1, w.push / 14));
  }
  return { x: toX, y: toY, bright };
}

function glowTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, alpha] of [[0, 1], [0.35, 0.55], [0.7, 0.14], [1, 0]] as const) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  return Texture.from(canvas);
}

/**
 * The floor of the arena: drifting stars, a soft glow, and a grid that ripples when something
 * blows up. All of it stays dim, so that nothing here is ever taken for a bullet.
 */
export class Backdrop {
  /** With reduced motion nothing drifts or ripples. */
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly glows: Sprite[];
  private readonly stars: { sprite: Sprite; x: number; y: number; depth: number; alpha: number }[];
  private readonly grid = new Graphics();
  /** The lit parts of the grid, from faint to bright. */
  private readonly crests = CREST_LIGHT.map(() => new Graphics());
  /** With a cut-off view you need to see where the arena really ends. */
  private readonly wall = new Graphics().rect(0, 0, ARENA.w, ARENA.h).stroke({ width: 4, color: 0xffffff, alignment: 1 });
  /** Red walls: a boss is in here with you. */
  danger = false;
  private waves: Wave[] = [];
  private rippled = true;
  private time = Math.random() * 1000;
  private lean = { x: 0, y: 0 };

  constructor(parent: Container, spark: Texture) {
    const glow = glowTexture();
    this.glows = GLOWS.map(({ color, size, alpha }) => new Sprite({ texture: glow, anchor: 0.5, scale: size, tint: color, alpha, blendMode: 'add' }));
    this.stars = Array.from({ length: STARS }, (_, i) => {
      const depth = 0.25 + 0.75 * (i / STARS) ** 2;
      const sprite = new Sprite({ texture: spark, anchor: 0.5, scale: 0.05 + 0.1 * depth, blendMode: 'add' });
      sprite.tint = i % 3 === 0 ? 0xffffff : 0x9db8ff;
      return { sprite, x: Math.random() * ARENA.w, y: Math.random() * ARENA.h, depth, alpha: 0.1 + 0.22 * depth };
    });
    parent.addChild(...this.glows, ...this.stars.map((s) => s.sprite), this.grid, ...this.crests, this.wall);
  }

  /** Sends a ripple through the grid. push: 6 is a nudge, 40 the end of a boss. */
  wave(x: number, y: number, push: number): void {
    if (this.calm.matches) return;
    const wave = { x, y, push, age: 0, lasts: 0.45 + push / 45 };
    if (this.waves.length < MOST_WAVES) this.waves.push(wave);
    else {
      // A big one takes the place of the smallest.
      const least = this.waves.reduce((a, b, i, all) => (b.push < all[a]!.push ? i : a), 0);
      if (this.waves[least]!.push <= push) this.waves[least] = wave;
    }
  }

  clear(): void {
    this.waves = [];
  }

  /** at: what the stars shift against. */
  draw(dt: number, at: { x: number; y: number }): void {
    this.wall.tint = this.danger ? 0xa8485a : 0x34446f;
    const still = this.calm.matches;
    if (!still) this.time += dt;
    const t = this.time;
    const follow = still ? 0 : Math.min(1, dt * 4);
    this.lean.x += (ARENA.w / 2 - at.x - this.lean.x) * follow;
    this.lean.y += (ARENA.h / 2 - at.y - this.lean.y) * follow;
    this.glows.forEach((s, i) => {
      const g = GLOWS[i]!;
      s.position.set(
        ARENA.w * g.x + Math.sin(t / 11 + i * 2) * 130 + this.lean.x * 0.05,
        ARENA.h * g.y + Math.cos(t / 14 + i * 3) * 80 + this.lean.y * 0.05,
      );
    });
    this.stars.forEach((s, i) => {
      const x = s.x - t * 9 * s.depth + this.lean.x * 0.09 * s.depth;
      const y = s.y + t * 3 * s.depth + this.lean.y * 0.09 * s.depth;
      s.sprite.position.set(((x % ARENA.w) + ARENA.w) % ARENA.w, ((y % ARENA.h) + ARENA.h) % ARENA.h);
      s.sprite.alpha = s.alpha * (0.75 + 0.25 * Math.sin(t * 1.7 + i * 1.9));
    });
    for (const w of this.waves) w.age += dt;
    this.waves = this.waves.filter((w) => w.age < w.lasts);
    // A grid at rest costs nothing.
    if (!this.waves.length && !this.rippled) return;
    this.rippled = this.waves.length > 0;
    this.drawGrid();
  }

  private drawGrid(): void {
    const { grid, crests } = this;
    grid.clear();
    for (const c of crests) c.clear();
    const lit = crests.map(() => false);
    const line = (count: number, at: (i: number) => [number, number]) => {
      let last = { x: 0, y: 0, bright: 0 };
      for (let i = 0; i <= count; i++) {
        const p = bend(...at(i), this.waves);
        if (i === 0) grid.moveTo(p.x, p.y);
        else {
          grid.lineTo(p.x, p.y);
          const light = CREST_LIGHT.filter(({ from }) => (p.bright + last.bright) / 2 > from).length - 1;
          if (light >= 0) {
            lit[light] = true;
            crests[light]!.moveTo(last.x, last.y).lineTo(p.x, p.y);
          }
        }
        last = p;
      }
    };
    const bends = this.waves.length > 0;
    const [tall, wide] = bends ? [ARENA.h / BEND, ARENA.w / BEND] : [1, 1];
    for (let x = CELL; x < ARENA.w; x += CELL) line(tall, (i) => [x, (i * ARENA.h) / tall]);
    for (let y = CELL; y < ARENA.h; y += CELL) line(wide, (i) => [(i * ARENA.w) / wide, y]);
    grid.stroke({ width: 1, color: LINE, alpha: 0.4 });
    crests.forEach((c, i) => lit[i] && c.stroke({ width: 2, color: 0x6f9bff, alpha: CREST_LIGHT[i]!.alpha }));
  }
}
