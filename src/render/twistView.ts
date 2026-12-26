import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { ARENA } from '../config/balance';
import { BRAIN } from '../config/enemies';
import { TWIST } from '../config/twists';
import type { Game, Ghost } from '../sim/game';
import { BlackHole, Blackout, Lasers, Lava, Shrink, gapAim } from '../sim/twistsArena';
import { Rewind, Swap } from '../sim/twistsGhosts';
import { HotCore, OneBullet } from '../sim/twistsRules';
import { ENEMY_LOOKS, ghostColor } from './looks';

type Spot = { x: number; y: number };

const RED = 0xff4d5e;
const LAVA = 0xff6a1f;
export const TWIN_COLOR = 0xff8df2;

const radians = (aim: number): number => (aim / 1024) * Math.PI * 2;
/** The darkness is soft anyway, so it is drawn small and stretched. */
const DARK_SCALE = 4;

/** Where a shield cracks, one after the other: from -1 to 1 along it, and how far each crack leans. */
const CRACKS = [[0.12, 0.07], [-0.45, 0.06], [0.6, -0.08], [-0.15, -0.07], [0.35, 0.05], [-0.75, 0.07], [0.85, 0.05]] as const;
const LOST_PIECES = [2, 6, 4];

/** Everything a twist adds to the arena, apart from ships and bullets. */
export class TwistView {
  /** On the floor. */
  readonly floor = new Graphics();
  /** On top of everything, the darkness included. */
  readonly over = new Graphics();
  readonly dark: Sprite;
  private readonly shade: CanvasRenderingContext2D;

  /** How worn each shield was when it was last hit, and when that was. */
  private readonly worn = new WeakMap<Ghost, { worn: number; at: number }>();

  constructor(floor: Container, dark: Container, over: Container) {
    const canvas = document.createElement('canvas');
    canvas.width = ARENA.w / DARK_SCALE;
    canvas.height = ARENA.h / DARK_SCALE;
    this.shade = canvas.getContext('2d')!;
    this.dark = new Sprite({ texture: Texture.from(canvas), scale: DARK_SCALE, visible: false });
    floor.addChild(this.floor);
    dark.addChild(this.dark);
    over.addChild(this.over);
  }

  /** at: where your ships are drawn this frame. place: the same for a ghost. */
  draw(game: Game, time: number, at: Spot[], place: (g: Ghost) => Spot): void {
    const { floor, over } = this;
    floor.clear();
    over.clear();
    this.dark.visible = false;
    for (const t of game.twists) {
      if (t instanceof Lava) this.lava(t, time);
      else if (t instanceof BlackHole) this.hole(t, time);
      else if (t instanceof Shrink) this.walls(game, t, time);
      else if (t instanceof Lasers) this.lasers(t, time);
      else if (t instanceof Blackout) this.darkness(game, t, at);
      else if (t instanceof OneBullet) this.looseBullet(t, time);
      else if (t instanceof HotCore) this.hotCore(t, time);
      else if (t instanceof Rewind) {
        for (const r of t.soon) {
          const k = 1 - (r.at - game.ghostTime) / TWIST.rewind.warn;
          over.circle(r.x, r.y, 3 + 7 * k).stroke({ width: 2, color: ghostColor(r.owner), alpha: 0.4 + 0.6 * k });
        }
      } else if (t instanceof Swap) {
        for (const v of t.volleys) {
          const k = 1 - v.left / TWIST.swap.after;
          over.circle(v.x, v.y, 50 - 30 * k).stroke({ width: 3, color: RED, alpha: 0.9 });
          for (const g of game.ghosts) {
            if (g.alive && g.role === 'ghost') over.moveTo(g.x, g.y).lineTo(v.x, v.y).stroke({ width: 1.5, color: ghostColor(g.round), alpha: 0.25 + 0.5 * k });
          }
        }
      } else if (t.id === 'noGuns') this.spikes(game);
      else if (t.id === 'twins') {
        for (let y = 10; y < ARENA.h; y += 40) floor.moveTo(ARENA.w / 2, y).lineTo(ARENA.w / 2, y + 20);
        floor.stroke({ width: 2, color: TWIN_COLOR, alpha: 0.35 });
      }
    }
    this.enemies(game, time, place);
  }

  /** Aim lines, shields and whatever else belongs to an enemy but moves apart from it. */
  private enemies(game: Game, time: number, place: (g: Ghost) => Spot): void {
    const { over } = this;
    for (const g of game.ghosts) {
      if (!g.alive || !g.npc) continue;
      const { kind, phase, left } = g.npc;
      const { color } = ENEMY_LOOKS[kind];
      const a = radians(g.aim);
      const { x, y } = place(g);
      if (kind === 'sniper' && phase === 'aim') {
        const { lock, range } = BRAIN.sniper;
        const locked = left <= lock;
        over.moveTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22)
          .lineTo(x + Math.cos(a) * range, y + Math.sin(a) * range)
          .stroke({ width: locked ? 4 : 1.5, color: locked ? 0xffffff : color, alpha: locked ? 0.9 : 0.65 });
      }
      if (kind === 'shielder' && game.sees(x, y)) {
        this.shield(g, x, y, a, time);
      }
      if (kind === 'lurker' && phase === 'aim') {
        // The eyes are all the warning you get in the dark.
        for (const side of [-1, 1]) over.circle(x + side * 6, y - 3, 4 + Math.sin(time) * 1).fill({ color: 0xffffff });
        const reach = BRAIN.lurker.speed * BRAIN.lurker.lunge;
        over.moveTo(x, y).lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach)
          .stroke({ width: 26, color: RED, alpha: 0.16 });
      }
      if (kind === 'hunter' && !game.sees(x, y)) {
        for (const side of [-1, 1]) over.circle(x + side * 6.5, y - 3, 4).fill({ color: RED });
      }
    }
    for (const a of game.arrivals) {
      const k = 1 - a.left / 48;
      const { color } = ENEMY_LOOKS[a.kind];
      over.circle(a.x, a.y, 44 - 24 * k).stroke({ width: 2, color, alpha: 0.35 + 0.6 * k });
    }
  }

  /** The plate a Shielder hides behind. Every hit cracks it further, and then pieces fall out. */
  private shield(g: Ghost, x: number, y: number, a: number, time: number): void {
    const { shield, maxShield } = g.npc!;
    if (shield <= 0) return;
    const { over } = this;
    const worn = 1 - shield / maxShield;
    const last = this.worn.get(g);
    if (!last || last.worn !== worn) this.worn.set(g, { worn, at: worn > 0 ? time : -99 });
    const hit = time - this.worn.get(g)!.at < 6;
    const half = radians(BRAIN.shielder.blocks);
    const r = g.radius + 13 + (hit ? 2 : 0);
    const pieces = 8;
    const piece = (half * 2) / pieces;
    const color = hit ? 0xffffff : worn > 0.55 ? 0xffc9a8 : 0xcfe2ff;
    const gone = LOST_PIECES.slice(0, worn >= 0.75 ? 3 : worn >= 0.55 ? 1 : 0);
    for (let i = 0; i < pieces; i++) {
      if (gone.includes(i)) continue;
      const from = a - half + i * piece;
      over.moveTo(x + Math.cos(from) * r, y + Math.sin(from) * r).arc(x, y, r, from, from + piece + 0.01);
    }
    over.stroke({ width: 9, color, alpha: 0.95 });
    for (const [at, lean] of CRACKS.slice(0, Math.ceil(worn * CRACKS.length))) {
      const spot = (off: number, out: number): [number, number] =>
        [x + Math.cos(a + (at + off) * half) * (r + out), y + Math.sin(a + (at + off) * half) * (r + out)];
      over.moveTo(...spot(-lean, -7)).lineTo(...spot(lean, -2)).lineTo(...spot(-lean * 0.6, 2)).lineTo(...spot(lean * 1.2, 7));
    }
    if (worn > 0) over.stroke({ width: 2.2, color: 0x0a0f20 });
  }

  private lava(t: Lava, time: number): void {
    const { tile, warn } = TWIST.lava;
    const { floor } = this;
    for (let i = 0; i < t.tiles.length; i++) {
      const left = t.tiles[i]!;
      if (left === 0) continue;
      const x = (i % Lava.cols) * tile;
      const y = Math.floor(i / Lava.cols) * tile;
      if (left < 0) {
        floor.rect(x, y, tile, tile).fill({ color: LAVA, alpha: 0.42 + Math.sin(time / 14 + i) * 0.07 })
          .rect(x + 3, y + 3, tile - 6, tile - 6).stroke({ width: 2, color: 0xffb35c, alpha: 0.55 });
        continue;
      }
      const k = 1 - left / warn;
      const blink = Math.sin((time * (2 + 5 * k)) / 12) > 0 ? 0.3 : 0.1;
      const m = (tile / 2) * (1 - k);
      floor.rect(x + m, y + m, tile - 2 * m, tile - 2 * m).fill({ color: LAVA, alpha: blink })
        .rect(x + 2, y + 2, tile - 4, tile - 4).stroke({ width: 2, color: LAVA, alpha: 0.8 });
    }
  }

  private hole(t: BlackHole, time: number): void {
    const { floor } = this;
    const { mouth } = TWIST.hole;
    floor.circle(t.x, t.y, t.ring).fill({ color: 0x7a3cff, alpha: 0.08 }).stroke({ width: 2, color: RED, alpha: 0.7 });
    for (let i = 0; i < 6; i++) {
      // Rings that keep falling in.
      const k = 1 - ((time / 90 + i / 6) % 1);
      floor.circle(t.x, t.y, mouth + (t.ring - mouth) * k).stroke({ width: 2, color: 0xa77bff, alpha: 0.4 * (1 - k) + 0.05 });
      const a = time / 25 + (i * Math.PI) / 3;
      const r = mouth + 8;
      floor.moveTo(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r).arc(t.x, t.y, r, a, a + 0.6)
        .stroke({ width: 4, color: 0xd6c2ff, alpha: 0.9 });
    }
    floor.circle(t.x, t.y, mouth).fill({ color: 0x000000 }).stroke({ width: 3, color: 0xffffff, alpha: 0.9 });
  }

  private walls(game: Game, t: Shrink, time: number): void {
    if (t.closed === 0) return;
    const { x0, y0, x1, y1 } = game.field;
    const { over } = this;
    for (const [x, y, w, h] of [
      [0, 0, ARENA.w, y0], [0, y1, ARENA.w, ARENA.h - y1], [0, y0, x0, y1 - y0], [x1, y0, ARENA.w - x1, y1 - y0],
    ] as const) over.rect(x, y, w, h).fill({ color: 0x1a0a18, alpha: 0.88 });
    // Two jagged lines that never hold still.
    for (const [seed, color, width] of [[0, RED, 4], [2.4, 0xffffff, 1.5]] as const) {
      const jag = (i: number) => Math.sin(i * 12.9 + Math.floor(time / 3) * 7.7 + seed) * 5;
      const step = 26;
      over.moveTo(x0, y0);
      let i = 0;
      for (let x = x0; x < x1; x += step) over.lineTo(x, y0 + jag(i++));
      for (let y = y0; y < y1; y += step) over.lineTo(x1 + jag(i++), y);
      for (let x = x1; x > x0; x -= step) over.lineTo(x, y1 + jag(i++));
      for (let y = y1; y > y0; y -= step) over.lineTo(x0 + jag(i++), y);
      over.lineTo(x0, y0).stroke({ width, color, alpha: 0.9 });
    }
  }

  private lasers(t: Lasers, time: number): void {
    const { over } = this;
    const { gap, width, warn } = TWIST.lasers;
    for (const b of t.beams) {
      const long = b.upright ? ARENA.h : ARENA.w;
      const wide = b.upright ? ARENA.w : ARENA.h;
      const [from, to] = [b.gap - gap / 2, b.gap + gap / 2];
      const line = (across1: number, along1: number, across2: number, along2: number) =>
        (b.upright ? over.moveTo(across1, along1).lineTo(across2, along2) : over.moveTo(along1, across1).lineTo(along2, across2));
      if (b.warn > 0) {
        const k = 1 - b.warn / warn;
        // Where the gap will pass, so you can already head for it.
        for (const along of [from, to]) line(0, along, wide, along).stroke({ width: 1.5, color: 0xffffff, alpha: 0.15 + 0.3 * k });
        const at = b.at + b.way * 10;
        const blink = Math.sin(time / 3) > 0 ? 1 : 0.35;
        line(at, 0, at, from).stroke({ width: 3, color: RED, alpha: blink });
        line(at, to, at, long).stroke({ width: 3, color: RED, alpha: blink });
        for (let along = 40; along < long; along += 80) {
          if (along > from - 10 && along < to + 10) continue;
          const tip = at + b.way * (22 + 10 * k);
          line(at + b.way * 8, along - 10, tip, along).stroke({ width: 3, color: RED, alpha: blink });
          line(at + b.way * 8, along + 10, tip, along).stroke({ width: 3, color: RED, alpha: blink });
        }
        continue;
      }
      for (const along of [from, to]) line(b.at, along, b.at + b.way * 150, along).stroke({ width: 1.5, color: 0xffffff, alpha: 0.35 });
      for (const [w, color, alpha] of [[width * 4, RED, 0.22], [width * 2, RED, 0.9], [width * 0.7, 0xffffff, 1]] as const) {
        line(b.at, 0, b.at, from).stroke({ width: w, color, alpha });
        line(b.at, to, b.at, long).stroke({ width: w, color, alpha });
      }
    }
  }

  private darkness(game: Game, t: Blackout, at: { x: number; y: number }[]): void {
    const c = this.shade;
    const { width, height } = c.canvas;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, width, height);
    c.fillStyle = 'rgb(2 3 8 / 0.985)';
    c.fillRect(0, 0, width, height);
    c.globalCompositeOperation = 'destination-out';
    const light = (x: number, y: number, radius: number, strength: number) => {
      const [cx, cy, r] = [x / DARK_SCALE, y / DARK_SCALE, radius / DARK_SCALE];
      const g = c.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
      g.addColorStop(0, `rgb(0 0 0 / ${strength})`);
      g.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();
    };
    for (const o of at) light(o.x, o.y, t.light * 1.08, 1);
    this.dark.texture.source.update();
    this.dark.visible = true;

    for (const g of t.glows) {
      // A fake looks exactly like the real thing.
      const k = Math.sin((g.left / TWIST.blackout.glow) * Math.PI);
      this.over.circle(g.x, g.y, 30).fill({ color: 0xffd166, alpha: 0.22 * k })
        .poly([g.x, g.y - 16, g.x + 16, g.y, g.x, g.y + 16, g.x - 16, g.y]).fill({ color: 0xffd166, alpha: 0.75 * k });
    }
    // Mines at the edge of what you see light up before you are too close.
    for (const b of game.bombs) {
      if (!b.lasting) continue;
      const near = Math.min(...at.map((o) => Math.hypot(o.x - b.x, o.y - b.y)));
      if (near > t.light + 25) continue;
      this.over.circle(b.x, b.y, 13).stroke({ width: 2, color: RED, alpha: 0.9 });
    }
  }

  private looseBullet(t: OneBullet, time: number): void {
    if (!t.loose) return;
    const { x, y, taken } = t.loose;
    const r = 24 + Math.sin(time / 7) * 5;
    this.over.circle(x, y, 8).fill({ color: 0x7df9ff })
      .circle(x, y, 4).fill({ color: 0xffffff })
      .circle(x, y, r).stroke({ width: 3, color: taken ? ENEMY_LOOKS.thief.color : 0x7df9ff, alpha: 0.9 });
  }

  private hotCore(t: HotCore, time: number): void {
    if (t.phase === 'gone') return;
    const k = Math.max(0, t.fuse / t.fuseFrom);
    const late = k < 0.35;
    const color = late && Math.sin(time / 2) > 0 ? 0xffffff : k > 0.6 ? 0xffd166 : k > 0.35 ? 0xff9a3c : RED;
    const { x, y } = t;
    this.over.circle(x, y, 11).fill({ color, alpha: 0.9 })
      .moveTo(x, y - 20).arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k).stroke({ width: 4, color });
    // How far the blast would reach, once that matters.
    if (late) this.over.circle(x, y, TWIST.hotCore.blast).stroke({ width: 2, color: RED, alpha: 0.6 });
  }

  private spikes(game: Game): void {
    const { gap, spikes } = TWIST.noGuns;
    for (const c of game.cores) {
      const open = radians(gapAim(c, game.tick));
      const half = radians(gap / 2);
      const r = spikes - 6;
      this.over.moveTo(c.x + Math.cos(open + half) * r, c.y + Math.sin(open + half) * r)
        .arc(c.x, c.y, r, open + half, open - half + Math.PI * 2);
      const count = 10;
      for (let i = 0; i <= count; i++) {
        const a = open + half + ((Math.PI * 2 - 2 * half) * i) / count;
        this.over.moveTo(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r)
          .lineTo(c.x + Math.cos(a) * (spikes + 6), c.y + Math.sin(a) * (spikes + 6));
      }
      this.over.stroke({ width: 3, color: RED, alpha: 0.95 });
    }
  }
}
