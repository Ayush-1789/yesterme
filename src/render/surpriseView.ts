import { Container, Graphics } from 'pixi.js';
import { ARENA, CORE } from '../config/balance';
import { FAKE_COLOR, SURPRISE, SURPRISES } from '../config/surprises';
import type { Core, Game, Ghost } from '../sim/game';
import type { Surprises } from '../sim/surprises';
import { Darkness } from './darkness';

const RED = 0xff4d5e;
const TAU = Math.PI * 2;

/** Different every time, but the same for as long as you ask about the same thing. */
const rough = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5;
  return v - Math.floor(v);
};

/** Meteors on their way, cores about to burst, the one with a price on its head, and the weather. */
export class SurpriseView {
  /** Under cores and ships. */
  private readonly floor = new Graphics();
  /** Over them. */
  private readonly over = new Graphics();

  private readonly dark: Darkness;
  /** Where lightning strikes, and which flash it is. */
  private bolt = { x: 0, y: 0, count: 0 };

  constructor(floor: Container, dark: Container, over: Container) {
    this.dark = new Darkness(dark);
    floor.addChild(this.floor);
    over.addChild(this.over);
  }

  strike(x: number, y: number): void {
    this.bolt = { x, y, count: this.bolt.count + 1 };
  }

  /** at: where your ships are drawn this frame. */
  draw(game: Game, time: number, at: { x: number; y: number }[], place: (g: Ghost) => { x: number; y: number }): void {
    const { floor, over } = this;
    floor.clear();
    over.clear();
    this.dark.hide();
    const s = game.surprises;
    if (!s) return;
    const { fuse, radius } = SURPRISE.meteors;
    for (const m of s.meteors) {
      const k = 1 - Math.max(0, m.left) / fuse;
      const { color } = SURPRISES.meteors;
      floor.circle(m.x, m.y, radius).fill({ color: RED, alpha: 0.07 + 0.1 * k }).stroke({ width: 2, color: RED, alpha: 0.9 })
        .circle(m.x, m.y, radius * k).fill({ color, alpha: 0.2 });
      // It comes in from the upper right, faster and faster.
      const away = (1 - k * k) * 520;
      const [x, y] = [m.x + away * 0.55, m.y - away];
      for (let i = 5; i > 0; i--) over.circle(x + i * 7, y - i * 13, 11 - i * 1.6).fill({ color, alpha: 0.5 - i * 0.08 });
      over.circle(x, y, 12).fill({ color: 0xffd9a0 }).circle(x, y, 17).stroke({ width: 4, color, alpha: 0.8 });
    }
    for (const c of game.cores) if (c.fake !== undefined) this.fake(c, c.fake, time);
    if (s.kind === 'gravity') this.gravity(s, time);
    if (s.kind === 'storm') this.storm(s, time, at);
    if (s.kind === 'rush') {
      const { lasts, blinks } = SURPRISE.rush;
      const soon = s.left < blinks;
      for (const c of game.cores) {
        if (!c.extra) continue;
        const r = CORE.radius + 9;
        over.moveTo(c.x, c.y - r).arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + (TAU * s.left) / lasts)
          .stroke({ width: 3, color: soon ? RED : SURPRISES.rush.color, alpha: soon && time % 12 < 5 ? 0.3 : 0.95 });
      }
    }
    if (s.kind === 'bounty' && s.marked?.alive && game.sees(s.marked.x, s.marked.y)) {
      const { lasts, blinks } = SURPRISE.bounty;
      const { x, y } = place(s.marked);
      const soon = s.left < blinks;
      const color = soon && time % 10 < 5 ? 0xffffff : SURPRISES.bounty.color;
      const r = s.marked.radius + 20;
      over.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (TAU * s.left) / lasts).stroke({ width: 4, color });
      // Four hairs of a crosshair, closing in as time runs out.
      for (let i = 0; i < 4; i++) {
        const a = (i * TAU) / 4 + time / 60;
        const [dx, dy] = [Math.cos(a), Math.sin(a)];
        over.moveTo(x + dx * (r + 3), y + dy * (r + 3)).lineTo(x + dx * (r + 14), y + dy * (r + 14));
      }
      over.stroke({ width: 4, color });
    }
  }
  /** Green with a black middle, which nothing else is. */
  private fake(c: Core, fuse: number, time: number): void {
    const { floor } = this;
    const grow = Math.min(1, (time - c.bornTick) / 10 + 0.2);
    const lit = fuse < Infinity;
    const r = (CORE.radius + 3 + (lit ? 5 * Math.abs(Math.sin(time / 2)) : Math.sin((time + c.y) / 12))) * grow;
    const gem = (size: number) => [c.x, c.y - size, c.x + size, c.y, c.x, c.y + size, c.x - size, c.y];
    floor.circle(c.x, c.y, r * 1.6).fill({ color: FAKE_COLOR, alpha: lit ? 0.35 : 0.14 })
      .poly(gem(r)).fill({ color: lit && time % 6 < 3 ? 0xffffff : FAKE_COLOR })
      .poly(gem(r * 0.55)).fill({ color: 0x000000 });
  }

  /** Arrows that stream the way everything falls, and a glow along the wall it falls to. */
  private gravity(s: Surprises, time: number): void {
    const g = s.gravity!;
    const { floor } = this;
    const { color } = SURPRISES.gravity;
    const across = g.x !== 0;
    const long = across ? ARENA.w : ARENA.h;
    const wide = across ? ARENA.h : ARENA.w;
    const alpha = g.pulls ? 0.3 : 0.2 + 0.4 * Math.abs(Math.sin(time / 5));
    const way = g.x + g.y;
    const at = (along: number, side: number): [number, number] => (across ? [along, side] : [side, along]);
    const step = 160;
    const moved = g.pulls ? (time * 5) % step : 0;
    for (let side = 60, row = 0; side < wide; side += 120, row++) {
      for (let along = -step; along < long + step; along += step) {
        const tip = along + (row % 2) * (step / 2) + way * moved;
        floor.moveTo(...at(tip - way * 16, side - 16)).lineTo(...at(tip, side)).lineTo(...at(tip - way * 16, side + 16));
      }
    }
    floor.stroke({ width: 4, color, alpha });
    const wall = way > 0 ? long - 10 : 0;
    const [x, y] = at(wall, 0);
    floor.rect(x, y, across ? 10 : ARENA.w, across ? ARENA.h : 10).fill({ color, alpha: 0.3 + 0.5 * g.ahead });
  }

  /** Dark, with rain, until lightning shows everything for a moment. */
  private storm(s: Surprises, time: number, at: { x: number; y: number }[]): void {
    const { over, bolt } = this;
    const { lasts, light, shows } = SURPRISE.storm;
    const { color } = SURPRISES.storm;
    const bright = Math.min(1, (s.flash / shows) * 1.6);
    const falls = Math.min(1, (lasts - s.left) / 20);
    this.dark.draw(at, light * 1.08, falls * (1 - bright));
    for (let i = 0; i < 46; i++) {
      const y = ((rough(i + 9) * ARENA.h + time * (15 + 6 * rough(i + 3))) % (ARENA.h + 40)) - 20;
      const x = rough(i) * (ARENA.w + 100) - y * 0.12;
      over.moveTo(x, y).lineTo(x - 3, y + 24);
    }
    over.stroke({ width: 1.5, color, alpha: 0.2 });
    if (bright <= 0) return;
    let [x, y] = [bolt.x + 60 * (rough(bolt.count) - 0.5), 0];
    over.moveTo(x, y);
    for (let i = 1; i <= 7; i++) {
      x = bolt.x + (i === 7 ? 0 : 90 * (rough(bolt.count * 9 + i) - 0.5));
      y = (bolt.y * i) / 7;
      over.lineTo(x, y);
    }
    over.stroke({ width: 5 * bright, color, alpha: bright });
  }
}
