import { Texture } from 'pixi.js';
import { BULLET } from '../config/balance';
import { ENEMY_IDS, type EnemyId } from '../config/enemies';
import { SHIP_IDS, type ShipId } from '../config/ships';
import { DROP_IDS, type DropId } from '../config/drops';
import { ICONS, ICON_SIZE, type IconId } from './icons';
import { DROP_ICONS, ENEMY_LOOKS, SHIP_LOOKS } from './looks';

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

/** A picture of an icon, pointing right if it turns. fill: how solid it is inside its bright outline. */
export function icon(id: IconId, size: number, turns: number | null, look: { blur?: number; fill?: number; line?: number; dark?: boolean } = {}): Texture {
  const { blur = 7, fill = 1, line = 0, dark = false } = look;
  return bake(size + 30, (c) => {
    const path = new Path2D(ICONS[id]);
    const k = size / ICON_SIZE;
    c.rotate(((turns ?? 0) * Math.PI) / 180);
    c.scale(k, k);
    c.translate(-ICON_SIZE / 2, -ICON_SIZE / 2);
    c.lineJoin = 'round';
    c.shadowColor = '#fff';
    c.shadowBlur = blur * SCALE;
    c.lineWidth = line / k;
    c.strokeStyle = dark ? '#8c9ac4' : '#fff';
    if (line) c.stroke(path);
    c.fillStyle = dark ? '#010206' : '#fff';
    c.globalAlpha = fill;
    if (fill) c.fill(path);
  });
}

/** A Lurker is the one thing darker than the floor, so it comes in its own colours. */
function lurker(): Texture {
  const { icon: id, size } = ENEMY_LOOKS.lurker;
  return bake(size + 30, (c) => {
    c.save();
    c.scale(size / ICON_SIZE, size / ICON_SIZE);
    c.translate(-ICON_SIZE / 2, -ICON_SIZE / 2);
    const path = new Path2D(ICONS[id]);
    c.lineJoin = 'round';
    c.lineWidth = 36;
    c.strokeStyle = '#6f7dab';
    c.stroke(path);
    c.fillStyle = '#010206';
    c.fill(path);
    c.restore();
    c.shadowColor = c.fillStyle = '#fff';
    c.shadowBlur = 6 * SCALE;
    for (const x of [-4.5, 4.5]) {
      c.beginPath();
      c.ellipse(x, 4, 2.6, 3.6, 0, 0, Math.PI * 2);
      c.fill();
    }
  });
}

const enemy = (id: EnemyId): Texture => {
  const { icon: name, size, turns } = ENEMY_LOOKS[id];
  return id === 'lurker' ? lurker() : icon(name, size, turns);
};

/** Ghost styles from the shop. The shape stays the same, so you still see what flies there and where it aims. */
const STYLES = {
  plain: {},
  hollow: { fill: 0, line: 1.6, blur: 4 },
  wisp: { fill: 0.45, line: 0.8, blur: 14 },
} as const;
export type ShipStyle = keyof typeof STYLES;
export const SHIP_STYLES = Object.keys(STYLES) as ShipStyle[];

const ship = (id: ShipId): Record<ShipStyle, Texture> => {
  const { icon: name, size, turns } = SHIP_LOOKS[id];
  return Object.fromEntries(SHIP_STYLES.map((s) => [s, icon(name, size, turns, STYLES[s])])) as Record<ShipStyle, Texture>;
};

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
    ships: Object.fromEntries(SHIP_IDS.map((id) => [id, ship(id)])) as Record<ShipId, Record<ShipStyle, Texture>>,
    drops: Object.fromEntries(DROP_IDS.map((id) => [id, icon(DROP_ICONS[id], 34, null)])) as Record<DropId, Texture>,
    core: bake(80, (c) => {
      neon(c, new Path2D('M0 -16 L16 0 L0 16 L-16 0 Z'), 12, 0.25);
      c.fillStyle = '#fff';
      c.fill(new Path2D('M0 -6 L6 0 L0 6 L-6 0 Z'));
    }),
    // Yours is a streak, theirs a ball: readable without relying on colour.
    streak: bake(48, (c) => {
      c.shadowColor = '#fff';
      c.shadowBlur = 5 * SCALE;
      c.fillStyle = '#fff';
      // As wide as it hits, with a bright middle.
      const wide = BULLET.radius + BULLET.wider;
      c.globalAlpha = 0.5;
      c.beginPath();
      c.roundRect(-13, -wide, 26, wide * 2, wide);
      c.fill();
      c.globalAlpha = 1;
      c.beginPath();
      c.roundRect(-9, -wide / 2, 19, wide, wide / 2);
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
    mine: icon('teller-mine', 28, null),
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
