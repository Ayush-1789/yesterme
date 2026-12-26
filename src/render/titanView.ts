import { Container, Graphics } from 'pixi.js';
import { ARENA } from '../config/balance';
import { TITAN, TITANS } from '../config/bosses';
import { Colossus, Hive, Overseer, Serpent, Warden } from '../sim/bosses';
import type { Game, Ghost } from '../sim/game';
import { dim, hexagon } from './shapes';

type Spot = { x: number; y: number };

const RED = 0xff4d5e;
const DARK = 0x0b0f1f;
const TAU = Math.PI * 2;
const radians = (aim: number): number => (aim / 1024) * TAU;

/** Bosses of their own kind. Each has its own colour and shape, so you know it at a glance. */
export class TitanView {
  private readonly under = new Graphics();
  private readonly body = new Graphics();
  /** Lines you have to see, even in the dark. */
  private readonly over = new Graphics();
  /** When each piece was last hit, and what it had left then. */
  private readonly hits = new Map<Ghost, { hp: number; at: number }>();

  constructor(under: Container, body: Container, over: Container) {
    under.addChild(this.under);
    body.addChild(this.body);
    over.addChild(this.over);
  }

  /** place: where a piece is drawn this frame. */
  draw(game: Game, time: number, place: (g: Ghost) => Spot): void {
    this.under.clear();
    this.body.clear();
    this.over.clear();
    const titan = game.boss?.titan;
    if (!titan || game.boss!.defeated) {
      this.hits.clear();
      return;
    }
    const at = (g: Ghost): Spot & { seen: boolean; flash: boolean } => {
      const spot = place(g);
      const seen = game.sees(g.x, g.y);
      // In the dark, two eyes are all there is.
      if (!seen) for (const side of [-1, 1]) this.over.circle(spot.x + side * 8, spot.y, 4).fill({ color: TITANS[titan.id].color });
      return { ...spot, seen, flash: this.flash(g, time) };
    };
    if (titan instanceof Colossus) this.colossus(titan, time, at);
    else if (titan instanceof Overseer) this.overseer(titan, time, at);
    else if (titan instanceof Hive) this.hive(titan, time, at);
    else if (titan instanceof Serpent) this.serpent(titan, time, at);
    else if (titan instanceof Warden) this.warden(titan, time, at);
  }

  private flash(g: Ghost, time: number): boolean {
    const last = this.hits.get(g);
    if (!last || g.hp !== last.hp || time < last.at) this.hits.set(g, { hp: g.hp, at: last && g.hp < last.hp ? time : -99 });
    return time - this.hits.get(g)!.at < 5;
  }

  /** What is left of a piece, as a ring around it. */
  private left(g: Ghost, x: number, y: number, r: number, color: number): void {
    this.body.moveTo(x + r, y).arc(x, y, r, 0, TAU).stroke({ width: 3, color: dim(color, 0.3), alpha: 0.7 })
      .moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (TAU * g.hp) / g.maxHp).stroke({ width: 4, color: 0xffffff, alpha: 0.9 });
  }

  private bar(g: Ghost, x: number, y: number, color: number): void {
    const top = Math.max(118, y);
    this.body.rect(x - 70, top, 140, 7).fill({ color: 0x24304f }).rect(x - 70, top, (140 * g.hp) / g.maxHp, 7).fill({ color });
  }

  private colossus(t: Colossus, time: number, at: (g: Ghost) => Spot & { seen: boolean; flash: boolean }): void {
    const { body } = this;
    const { color } = TITANS.colossus;
    for (const [g, { size, left }] of t.parts) {
      const { x, y, seen, flash } = at(g);
      if (!seen) continue;
      const { every, warn } = TITAN.colossus;
      const about = every[size]! > 0 && left < warn;
      const r = g.radius + Math.sin(time / 9 + g.x / 50) * 1.5 + (about ? 3 * (1 - left / warn) : 0);
      const tone = flash ? 0xffffff : color;
      body.circle(x, y, r + 6).stroke({ width: 12, color: tone, alpha: 0.15 })
        .circle(x, y, r).fill({ color: dim(tone, flash ? 0.5 : 0.2) })
        .stroke({ width: 4, color: about && Math.sin(time) > 0 ? 0xffffff : tone });
      // You can see what will come out of it.
      const pieces = (cx: number, cy: number, radius: number, a: number, depth: number) => {
        if (depth > 3) return;
        for (const side of [-1, 1]) {
          const [px, py] = [cx + Math.cos(a) * side * radius * 0.5, cy + Math.sin(a) * side * radius * 0.5];
          body.circle(px, py, radius * 0.42).fill({ color, alpha: 0.18 }).stroke({ width: 2, color: tone, alpha: 0.8 });
          pieces(px, py, radius * 0.42, a + 1.3, depth + 1);
        }
      };
      pieces(x, y, r, time / 60 + size, size + 1);
      if (g.hp < g.maxHp) this.left(g, x, y, r + 8, color);
    }
  }

  private overseer(t: Overseer, time: number, at: (g: Ghost) => Spot & { seen: boolean; flash: boolean }): void {
    const { body, over } = this;
    const { color } = TITANS.overseer;
    const { lock, width } = TITAN.overseer;
    const eye = t.pieces[0];
    if (!eye) return;
    const { x, y, seen, flash } = at(eye);
    for (const l of t.lines) {
      const [fx, fy] = l.own ? [x, y] : [l.x, l.y];
      const a = radians(l.aim);
      const locked = l.left <= lock;
      const k = 1 - l.left / l.warn;
      const far = ARENA.w + ARENA.h;
      const [ex, ey] = [fx + Math.cos(a) * far, fy + Math.sin(a) * far];
      if (locked) over.moveTo(fx, fy).lineTo(ex, ey).stroke({ width: width + 14, color: RED, alpha: 0.3 });
      over.moveTo(fx, fy).lineTo(ex, ey)
        .stroke({ width: locked ? 4 : 1.5 + k, color: locked ? 0xffffff : color, alpha: locked ? 0.95 : 0.4 + 0.45 * k });
    }
    if (!seen) return;
    const tone = flash ? 0xffffff : color;
    const aiming = t.lines.length > 0;
    const open = aiming ? 1 : 0.72 + Math.sin(time / 20) * 0.08;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + time / (aiming ? 25 : 90);
      body.moveTo(x + Math.cos(a) * 44, y + Math.sin(a) * 44).lineTo(x + Math.cos(a) * 56, y + Math.sin(a) * 56);
    }
    body.stroke({ width: 4, color: tone, alpha: 0.85 });
    body.circle(x, y, 39).stroke({ width: 9, color: tone, alpha: 0.16 })
      .moveTo(x - 38, y).quadraticCurveTo(x, y - 48 * open, x + 38, y).quadraticCurveTo(x, y + 48 * open, x - 38, y)
      .fill({ color: dim(tone, flash ? 0.5 : 0.2) }).stroke({ width: 4, color: tone });
    const a = radians(eye.aim);
    const [ix, iy] = [x + Math.cos(a) * 10, y + Math.sin(a) * 7];
    body.circle(ix, iy, 13 * open).fill({ color: aiming ? RED : tone, alpha: 0.9 }).circle(ix, iy, 5).fill({ color: 0xffffff });
    this.bar(eye, x, y - 78, color);
  }

  private hive(t: Hive, time: number, at: (g: Ghost) => Spot & { seen: boolean; flash: boolean }): void {
    const { body, under } = this;
    const { color } = TITANS.hive;
    const { orbit, regrow } = TITAN.hive;
    const c = at(t.core);
    if (c.seen) {
      under.circle(c.x, c.y, orbit).stroke({ width: 2, color, alpha: 0.25 });
      const bare = t.cells.filter((o) => o === null).length;
      const tone = c.flash ? 0xffffff : color;
      const r = 32 + Math.sin(time / 7) * (1 + bare * 0.5);
      body.poly(hexagon(c.x, c.y, r + 6, time / 80)).stroke({ width: 11, color: tone, alpha: 0.16 })
        .poly(hexagon(c.x, c.y, r, time / 80)).fill({ color: dim(tone, c.flash ? 0.6 : 0.25) }).stroke({ width: 4, color: tone })
        .poly(hexagon(c.x, c.y, r * 0.5, -time / 60)).fill({ color: bare > 2 ? 0xffffff : tone, alpha: 0.9 });
      this.bar(t.core, c.x, c.y - 112, color);
      if (bare > 0) {
        body.moveTo(c.x, c.y - r - 9).arc(c.x, c.y, r + 9, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - t.regrow / regrow))
          .stroke({ width: 2.5, color: 0x8fe0a4, alpha: 0.8 });
      }
    }
    for (const g of t.cells) {
      if (!g) continue;
      const { x, y, seen, flash } = at(g);
      if (!seen) continue;
      const tone = flash ? 0xffffff : color;
      body.poly(hexagon(x, y, g.radius + 2, time / 40)).fill({ color: dim(tone, flash ? 0.6 : 0.3) }).stroke({ width: 3, color: tone })
        .circle(x, y, 4).fill({ color: 0xff4040 });
      if (g.hp < g.maxHp) this.left(g, x, y, g.radius + 7, color);
    }
  }

  private serpent(t: Serpent, time: number, at: (g: Ghost) => Spot & { seen: boolean; flash: boolean }): void {
    const { body, over } = this;
    const { color } = TITANS.serpent;
    // From the tail to the neck, so the head lies on top.
    for (const [i, g] of [...t.body.entries()].reverse()) {
      const { x, y, seen, flash } = at(g);
      const weak = i === t.body.length - 1;
      if (weak) this.target(x, y, g.radius, time);
      if (!seen) continue;
      const r = g.radius * (weak ? 1 : 0.94);
      const tone = weak ? (flash ? RED : 0xffffff) : color;
      body.circle(x, y, r).fill({ color: dim(tone, weak ? 0.65 : 0.16) }).stroke({ width: 3, color: tone, alpha: weak ? 1 : 0.75 });
      if (!weak) {
        const a = radians(g.aim);
        for (const side of [-1, 1]) {
          body.moveTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7).lineTo(x + Math.cos(a + side * 2) * 11, y + Math.sin(a + side * 2) * 11);
        }
        body.stroke({ width: 2, color, alpha: 0.7 });
      } else this.left(g, x, y, r + 7, color);
    }
    const g = t.head;
    if (!g.alive) return;
    const { x, y, seen, flash } = at(g);
    const a = radians(g.aim);
    if (t.aiming) {
      const { speed, ticks } = TITAN.serpent.lunge;
      const long = speed * ticks;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      over.moveTo(x, y).lineTo(x + c * long, y + s * long).stroke({ width: g.radius * 2, color: RED, alpha: 0.16 + 0.14 * Math.abs(Math.sin(time / 3)) })
        .moveTo(x + c * (long - 26) - s * 20, y + s * (long - 26) + c * 20).lineTo(x + c * long, y + s * long)
        .lineTo(x + c * (long - 26) + s * 20, y + s * (long - 26) - c * 20).stroke({ width: 4, color: RED, alpha: 0.9 });
    }
    const weak = t.body.length === 0;
    if (weak) this.target(x, y, g.radius + 4, time);
    if (!seen) return;
    const tone = flash ? 0xffffff : t.aiming && Math.sin(time) > 0 ? 0xffffff : color;
    const p = (angle: number, r: number): [number, number] => [x + Math.cos(a + angle) * r, y + Math.sin(a + angle) * r];
    body.circle(x, y, 30).stroke({ width: 10, color: tone, alpha: 0.14 })
      .poly([...p(0.28, 33), ...p(0, 19), ...p(-0.28, 33), ...p(-1.25, 25), ...p(-2.5, 22), ...p(Math.PI, 13), ...p(2.5, 22), ...p(1.25, 25)])
      .fill({ color: dim(tone, 0.4) }).stroke({ width: 4, color: tone });
    for (const side of [-1, 1]) body.circle(...p(side * 0.75, 15), 3.8).fill({ color: 0xffffff });
    if (weak) this.bar(g, x, y - 62, color);
  }

  /** Four corners around the one thing you can hurt. */
  private target(x: number, y: number, radius: number, time: number): void {
    const r = radius + 17 + Math.sin(time / 6) * 4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + time / 45;
      this.over.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r).arc(x, y, r, a, a + 0.75);
    }
    this.over.stroke({ width: 3, color: 0xffd166, alpha: 0.95 });
  }

  private warden(t: Warden, time: number, at: (g: Ghost) => Spot & { seen: boolean; flash: boolean }): void {
    const { body, over } = this;
    const { color } = TITANS.warden;
    const { radius, gap, slam } = TITAN.warden;
    const g = t.body;
    if (!g.alive) return;
    const { x, y, seen, flash } = at(g);
    const mid = radians(g.gap ?? 0);
    const half = radians(gap / 2);
    const { glow } = t;
    if (glow > 0) {
      // Everything but the way out turns red.
      const far = 130 + 190 * glow;
      over.moveTo(x, y).arc(x, y, far, mid + half, mid - half + TAU).lineTo(x, y).fill({ color: RED, alpha: 0.08 + 0.16 * glow });
      for (const side of [-1, 1]) {
        over.moveTo(x + Math.cos(mid + side * half) * radius, y + Math.sin(mid + side * half) * radius)
          .lineTo(x + Math.cos(mid + side * half) * slam.range * 0.6, y + Math.sin(mid + side * half) * slam.range * 0.6);
      }
      over.stroke({ width: 3, color: 0x8fe0a4, alpha: 0.4 + 0.6 * glow });
    }
    if (!seen) return;
    const tone = glow > 0 && Math.sin(time * (0.4 + glow)) > 0 ? 0xffffff : color;
    const ring = (r: number, width: number, alpha: number) =>
      body.moveTo(x + Math.cos(mid + half) * r, y + Math.sin(mid + half) * r).arc(x, y, r, mid + half, mid - half + TAU).stroke({ width, color: tone, alpha });
    body.circle(x, y, radius - 4).fill({ color: DARK, alpha: 0.85 });
    ring(radius + 3, 18, 0.18);
    ring(radius, 9, 1);
    ring(radius - 14, 2.5, 0.6);
    // What you have to hit sits behind the gap.
    const inner = flash ? 0xffffff : RED;
    const r = 23 + Math.sin(time / 6) * 2;
    body.circle(x, y, r + 5).stroke({ width: 9, color: inner, alpha: 0.18 }).circle(x, y, r).fill({ color: inner, alpha: flash ? 0.9 : 0.4 }).stroke({ width: 3, color: inner })
      .circle(x + Math.cos(mid) * 9, y + Math.sin(mid) * 9, 6).fill({ color: 0xffffff });
    this.bar(g, x, y - radius - 26, color);
  }
}
