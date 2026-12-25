import { Texture } from 'pixi.js';
import { ENEMY_IDS, type EnemyId } from '../config/enemies';
import { ENEMY_LOOKS } from './looks';

/**
 * Neon shapes are drawn once with their glow baked in. That costs nothing per
 * frame, unlike blur filters, so weak laptops keep up. All are white and tinted.
 */
const SCALE = 2;

function bake(size: number, draw: (c: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * SCALE;
  const c = canvas.getContext('2d')!;
  c.scale(SCALE, SCALE);
  c.translate(size / 2, size / 2);
  draw(c);
  return Texture.from(canvas);
}

function neon(c: CanvasRenderingContext2D, path: Path2D, blur: number, fill: number): void {
  c.lineJoin = 'round';
  c.lineWidth = 2.5;
  c.strokeStyle = '#fff';
  c.shadowColor = '#fff';
  c.shadowBlur = blur * SCALE;
  c.stroke(path);
  c.shadowBlur = 0;
  c.globalAlpha = fill;
  c.fillStyle = '#fff';
  c.fill(path);
  c.globalAlpha = 1;
  c.stroke(path);
}

/** A Lurker is the one thing darker than the floor, so it comes in its own colours. */
function lurker(c: CanvasRenderingContext2D): void {
  const body = new Path2D(ENEMY_LOOKS.lurker.path);
  c.fillStyle = '#010206';
  c.fill(body);
  c.lineWidth = 1.5;
  c.strokeStyle = '#4a567c';
  c.stroke(body);
  c.shadowColor = c.fillStyle = '#fff';
  c.shadowBlur = 6 * SCALE;
  for (const x of [-6, 6]) {
    c.beginPath();
    c.ellipse(x, -3, 3.2, 4.4, 0, 0, Math.PI * 2);
    c.fill();
  }
}

const enemy = (id: EnemyId): Texture =>
  bake(72, (c) => {
    if (id === 'lurker') return lurker(c);
    const { path, detail } = ENEMY_LOOKS[id];
    neon(c, new Path2D(path), 9, id === 'hunter' ? 0.2 : 0.3);
    c.lineWidth = 2;
    c.stroke(new Path2D(detail));
  });

export function createTextures() {
  return {
    enemies: Object.fromEntries(ENEMY_IDS.map((id) => [id, enemy(id)])) as Record<EnemyId, Texture>,
    /** A core for your twin: round, so it does not take colour to tell. */
    orb: bake(80, (c) => {
      const p = new Path2D();
      p.arc(0, 0, 14, 0, Math.PI * 2);
      neon(c, p, 12, 0.25);
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(0, 0, 5, 0, Math.PI * 2);
      c.fill();
    }),
    ship: bake(72, (c) => {
      neon(c, new Path2D('M17 0 L-12 -12 L-6 0 L-12 12 Z'), 9, 0.3);
    }),
    /** Ghost styles from the shop. The nose stays the same, so you still see where they aim. */
    hollow: bake(72, (c) => {
      neon(c, new Path2D('M17 0 L-12 -12 L-6 0 L-12 12 Z'), 5, 0);
      c.lineWidth = 1.2;
      c.stroke(new Path2D('M8 0 L-5 -5.5 L-2.5 0 L-5 5.5 Z'));
    }),
    wisp: bake(72, (c) => {
      neon(c, new Path2D('M17 0C10 -9 0 -13 -7 -11L-19 -13L-12 -6L-21 0L-12 6L-19 13L-7 11C0 13 10 9 17 0Z'), 9, 0.22);
      c.fillStyle = '#fff';
      for (const y of [-4, 4]) {
        c.beginPath();
        c.arc(4, y, 1.9, 0, Math.PI * 2);
        c.fill();
      }
    }),
    core: bake(80, (c) => {
      neon(c, new Path2D('M0 -16 L16 0 L0 16 L-16 0 Z'), 12, 0.25);
      c.fillStyle = '#fff';
      c.fill(new Path2D('M0 -6 L6 0 L0 6 L-6 0 Z'));
    }),
    // Yours is a streak, theirs a ball: readable without relying on colour.
    streak: bake(40, (c) => {
      c.shadowColor = '#fff';
      c.shadowBlur = 6 * SCALE;
      c.fillStyle = '#fff';
      c.beginPath();
      c.roundRect(-10, -2, 20, 4, 2);
      c.fill();
    }),
    ball: bake(36, (c) => {
      c.shadowColor = '#fff';
      c.shadowBlur = 7 * SCALE;
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(0, 0, 5, 0, Math.PI * 2);
      c.fill();
    }),
    ring: bake(140, (c) => {
      const p = new Path2D();
      p.arc(0, 0, 56, 0, Math.PI * 2);
      neon(c, p, 6, 0);
    }),
    heart: bake(120, (c) => {
      const p = new Path2D();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const d = i % 2 ? 22 : 32;
        p.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
      p.closePath();
      neon(c, p, 14, 0.35);
      c.beginPath();
      c.arc(0, 0, 8, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
    }),
    blade: bake(56, (c) => {
      neon(c, new Path2D('M0 -13 L5 -5 L13 0 L5 5 L0 13 L-5 5 L-13 0 L-5 -5 Z'), 7, 0.4);
    }),
    mine: bake(56, (c) => {
      const p = new Path2D();
      p.arc(0, 0, 8, 0, Math.PI * 2);
      for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        p.moveTo(x * 8, y * 8);
        p.lineTo(x * 13, y * 13);
      }
      neon(c, p, 6, 0.3);
    }),
    spark: bake(24, (c) => {
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 11);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.3, 'rgba(255,255,255,.6)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(-12, -12, 24, 24);
    }),
  };
}

export type Textures = ReturnType<typeof createTextures>;
