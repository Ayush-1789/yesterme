import { Application, Container, Graphics } from 'pixi.js';
import { ARENA } from '../config/balance';
import { DUEL } from '../config/duel';
import { SpritePool } from '../render/spritePool';
import { createTextures } from '../render/textures';
import { AIM_STEPS } from '../sim/math';
import type { Duel, DuelEvent } from '../sim/duel';

const FLOOR = 0x090c18;
const LINE = 0x24304f;
/** You are always cyan, and your friend is always orange. */
export const YOU = 0x7df9ff;
export const FRIEND = 0xff9a3c;
const MOST_SPARKS = 300;
/** A wrong guess smaller than this is glided over. A larger one is somebody coming back. */
const GLIDE = 220;

interface Spark {
  x: number; y: number; vx: number; vy: number; life: number; color: number; ring: number;
}

/** Draws a duel. Shares its shapes with the rest of the game. */
export class DuelView {
  private readonly app = new Application();
  private pools!: Record<'ship' | 'streak' | 'ball' | 'spark' | 'ring', SpritePool>;
  private readonly bars = new Graphics();
  private sparks: Spark[] = [];
  /** How far from its true place your friend's ship is drawn, shrinking to nothing. */
  private glide = { x: 0, y: 0 };

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      width: ARENA.w, height: ARENA.h, background: FLOOR, antialias: true, preference: 'webgl', autoStart: false, sharedTicker: false,
    });
    host.appendChild(this.app.canvas);
    const tex = createTextures();
    const grid = new Graphics();
    for (let x = 80; x < ARENA.w; x += 80) grid.moveTo(x, 0).lineTo(x, ARENA.h);
    for (let y = 80; y < ARENA.h; y += 80) grid.moveTo(0, y).lineTo(ARENA.w, y);
    grid.stroke({ width: 1, color: LINE, alpha: 0.45 });
    const things = new Container();
    this.app.stage.addChild(grid, things, this.bars);
    this.pools = {
      spark: new SpritePool(things, tex.spark), ring: new SpritePool(things, tex.ring),
      ship: new SpritePool(things, tex.ships.dart.plain),
      streak: new SpritePool(things, tex.streak), ball: new SpritePool(things, tex.ball),
    };
    const fit = () => {
      const width = host.clientWidth || ARENA.w;
      this.app.renderer.resolution = Math.min(devicePixelRatio || 1, 2);
      this.app.renderer.resize(width, (width * ARENA.h) / ARENA.w);
      this.app.stage.scale.set(width / ARENA.w);
    };
    new ResizeObserver(fit).observe(host);
    fit();
  }

  reset(): void {
    this.sparks = [];
    this.glide = { x: 0, y: 0 };
  }

  /** Your friend's ship was guessed wrong by this much. */
  jumped(x: number, y: number): void {
    this.glide.x += x;
    this.glide.y += y;
    if (Math.hypot(this.glide.x, this.glide.y) > GLIDE) this.glide = { x: 0, y: 0 };
  }

  show(events: readonly DuelEvent[], seat: number): void {
    for (const e of events) {
      const color = e.seat === seat ? YOU : FRIEND;
      if (e.type === 'dash' || e.type === 'back') this.ring(e.x, e.y, color, e.type === 'dash' ? 0.5 : 0.9);
      else if (e.type === 'hit') this.burst(e.x, e.y, color, 8, 4);
      else if (e.type === 'down') {
        this.burst(e.x, e.y, color, 40, 9);
        this.ring(e.x, e.y, color, 1.6);
      }
    }
  }

  /** share: how far between the last tick and the next one. dt: seconds since the last frame. */
  draw(duel: Duel, seat: number, share: number, dt: number): void {
    const { pools } = this;
    for (const pool of Object.values(pools)) pool.begin();
    this.bars.clear();
    const fade = Math.exp(-dt * 14);
    this.glide.x *= fade;
    this.glide.y *= fade;

    duel.fighters.forEach((f, i) => {
      if (f.down > 0) return;
      const own = i === seat;
      const x = f.fromX + (f.x - f.fromX) * share + (own ? 0 : this.glide.x);
      const y = f.fromY + (f.y - f.fromY) * share + (own ? 0 : this.glide.y);
      const ship = pools.ship.next();
      ship.position.set(x, y);
      ship.rotation = (f.aim / AIM_STEPS) * Math.PI * 2;
      ship.scale.set(0.5);
      ship.tint = own ? YOU : FRIEND;
      ship.alpha = f.safe > 0 ? 0.5 : 1;
      this.bars.rect(x - 24, y - 36, 48, 5).fill({ color: LINE });
      this.bars.rect(x - 24, y - 36, (48 * f.health) / DUEL.health, 5).fill({ color: own ? YOU : FRIEND });
    });
    for (const s of duel.shots) {
      const own = s.owner === seat;
      const shot = pools[own ? 'streak' : 'ball'].next();
      shot.position.set(s.x - s.vx * (1 - share), s.y - s.vy * (1 - share));
      shot.rotation = Math.atan2(s.vy, s.vx);
      shot.scale.set(0.5);
      shot.tint = own ? YOU : FRIEND;
    }
    this.sparks = this.sparks.filter((p) => {
      p.life -= dt * 2.5;
      if (p.life <= 0) return false;
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      const sprite = pools[p.ring ? 'ring' : 'spark'].next();
      sprite.position.set(p.x, p.y);
      sprite.scale.set(p.ring ? (p.ring * (1.2 - p.life)) / 2 : 0.35 + p.life * 0.4);
      sprite.alpha = p.life;
      sprite.tint = p.color;
      return true;
    });
    for (const pool of Object.values(pools)) pool.end();
    this.app.render();
  }

  private burst(x: number, y: number, color: number, count: number, speed: number): void {
    for (let i = 0; i < count && this.sparks.length < MOST_SPARKS; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = Math.random() * speed;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, color, ring: 0 });
    }
  }

  private ring(x: number, y: number, color: number, size: number): void {
    this.sparks.push({ x, y, vx: 0, vy: 0, life: 1, color, ring: size });
  }
}
