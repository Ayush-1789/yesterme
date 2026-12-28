import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { ARENA, BULLET } from '../config/balance';
import { BOSS, HEIST } from '../config/online';
import { SHIP_IDS, type ShipId } from '../config/ships';
import { ArenaView } from '../render/arenaView';
import { Backdrop } from '../render/backdrop';
import { Camera } from '../render/camera';
import { hexagon, dim } from '../render/shapes';
import { SpritePool } from '../render/spritePool';
import { createTextures, icon } from '../render/textures';
import { AIM_STEPS } from '../sim/math';
import { Boss } from '../sim/online/boss';
import { BEAM_WIDTH, gearLevel, type Body, type Fight, type FightEvent, type Ship } from '../sim/online/fight';
import { Heist } from '../sim/online/heist';
import { Possession } from '../sim/online/possession';
import { isHelper } from '../sim/online/ultimates';
import { EMOTE_MS } from './emotes';

const FLOOR = 0x090c18;
const LINE = 0x24304f;
/** The boss goes out in blasts: seconds after the first one, and how far from it. */
const BOSS_BLASTS = [[0.18, 50], [0.36, 70], [0.56, 45], [0.8, 0]] as const;
const RED = 0xff4d5e;
const GOLD = 0xffd166;
const ASLEEP = 0x7d8bb0;
const HOLE = 0xa974ff;
const WHITE = 0xffffff;
const ICE = 0x9fd8ff;
/** You are always cyan. */
const YOU = 0x7df9ff;
/** On your side, and against you. No cyan or gold: those are you and the cores. */
const MATES = [0x62f08c, 0xb7a6ff];
const RIVALS = [0xff9a3c, 0xff5fa2, 0xe4e9ff];
const MOST_SPARKS = 400;
/** A wrong guess smaller than this is glided over. A larger one is somebody coming back. */
const GLIDE = 220;
const DARK_SCALE = 4;

/** Everyone's colour, as seat sees them. */
export function colorsFor(sides: readonly number[], seat: number, boss: boolean): number[] {
  let [mates, rivals] = [0, 0];
  return sides.map((side, i) => {
    if (i === seat) return YOU;
    if (boss && side === 0) return RED;
    return side === sides[seat] ? MATES[mates++]! : RIVALS[rivals++]!;
  });
}

interface Spark {
  x: number; y: number; vx: number; vy: number; life: number; color: number; ring: number;
}

type PoolName = 'chaser' | 'sniper' | 'mine' | 'guard' | 'laser' | 'ghost' | 'boss' | 'core' | 'streak' | 'ball' | 'blade' | 'spark' | 'ring';

const radians = (aim: number): number => (aim / AIM_STEPS) * Math.PI * 2;
const between = (from: number, to: number, share: number): number => from + (to - from) * share;

/** Draws an online match. Shares its shapes with the rest of the game. */
export class FightView {
  private readonly app = new Application();
  private pools!: Record<PoolName, SpritePool>;
  /** Each ship as it is, and as an outline for past selves. */
  private hulls!: Record<ShipId, { plain: SpritePool; hollow: SpritePool }>;
  private all: SpritePool[] = [];
  private arena!: ArenaView;
  private backdrop!: Backdrop;
  readonly camera = new Camera();
  /** What still has to blow up. */
  private due: { left: number; go: () => void }[] = [];
  private readonly floor = new Graphics();
  private readonly over = new Graphics();
  private readonly labels = new Container();
  private readonly marks = new Container();
  private readonly dark: Sprite;
  private readonly shade: CanvasRenderingContext2D;
  private names: Text[] = [];
  /** How full each vault is. */
  private counts: Text[] = [];
  private colors: number[] = [];
  private ships: readonly ShipId[] = [];
  private bossSeat = -1;
  /** Whether this phone plays the boss. */
  private isBoss = false;
  /** How much its hits did, floating up. */
  private scores: { text: Text; left: number }[] = [];
  private emotes: { face: Text; left: number }[] = [];
  private sparks: Spark[] = [];
  /** How far from its true place each ship is drawn, shrinking to nothing. */
  private glides: { x: number; y: number }[] = [];
  private time = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = ARENA.w / DARK_SCALE;
    canvas.height = ARENA.h / DARK_SCALE;
    this.shade = canvas.getContext('2d')!;
    this.dark = new Sprite({ texture: Texture.from(canvas), scale: DARK_SCALE, visible: false });
  }

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      width: ARENA.w, height: ARENA.h, background: FLOOR, antialias: true, preference: 'webgl', autoStart: false, sharedTicker: false,
    });
    this.app.canvas.className = 'fight';
    host.appendChild(this.app.canvas);
    const tex = createTextures();
    const [behind, things, under, above] = [new Container(), new Container(), new Container(), new Container()];
    this.backdrop = new Backdrop(behind, tex.spark);
    this.arena = new ArenaView(under, above);
    this.app.stage.addChild(behind, under, this.floor, this.marks, things, above, this.over, this.dark, this.labels);
    const pool = (texture: Texture) => new SpritePool(things, texture);
    this.pools = {
      spark: pool(tex.spark), ring: pool(tex.ring), core: pool(tex.core), mine: pool(tex.enemies.mine),
      laser: pool(icon('laser-warning', 34, null)), chaser: pool(tex.enemies.chaser),
      sniper: pool(tex.enemies.sniper), guard: pool(tex.enemies.shielder), boss: pool(icon('daemon-skull', 58, null)),
      ghost: pool(icon('ghost', 36, null)), blade: pool(tex.blade),
      streak: pool(tex.streak), ball: pool(tex.ball),
    };
    this.hulls = Object.fromEntries(SHIP_IDS.map((id) => [id, { hollow: pool(tex.ships[id].hollow), plain: pool(tex.ships[id].plain) }])) as typeof this.hulls;
    this.all = [...Object.values(this.pools), ...Object.values(this.hulls).flatMap((h) => [h.hollow, h.plain])];
    this.camera.attach(this.app, host);
  }

  /** A new match. boss: the seat of the boss, or -1. */
  reset(names: readonly string[], colors: readonly number[], ships: readonly ShipId[], boss: number, seat: number): void {
    this.bossSeat = boss;
    this.isBoss = boss === seat;
    for (const s of this.scores) s.text.destroy();
    this.scores = [];
    this.ships = ships;
    for (const e of this.emotes) e.face.destroy();
    this.emotes = names.map(() => ({ face: this.text('', 34, WHITE), left: 0 }));
    this.sparks = [];
    this.due = [];
    this.backdrop.clear();
    this.glides = names.map(() => ({ x: 0, y: 0 }));
    this.colors = [...colors];
    for (const t of this.names) t.destroy();
    this.names = names.map((text, i) => this.text(text, 15, colors[i]!));
    for (const t of this.counts) t.destroy();
    this.counts = [];
  }

  private text(text: string, fontSize: number, fill: number, layer = this.labels): Text {
    const t = new Text({ text, anchor: 0.5, resolution: 2, style: { fontFamily: 'system-ui, sans-serif', fontSize, fontWeight: '700', fill } });
    layer.addChild(t);
    return t;
  }

  /** Shows a face above somebody for a moment. */
  emote(seat: number, face: string): void {
    const e = this.emotes[seat];
    if (!e) return;
    e.face.text = face;
    e.left = EMOTE_MS.shown / 1000;
  }

  private drawEmotes(f: Fight, seat: number, share: number, dt: number): void {
    this.emotes.forEach((e, i) => {
      const s = f.ships[i]!;
      e.left -= dt;
      // It must not give away somebody who has vanished.
      e.face.visible = e.left > 0 && !s.gone && (!s.cloak || s.side === f.ships[seat]!.side);
      if (!e.face.visible) return;
      const { x, y } = this.at(s, seat, share);
      const up = s.radius + 58;
      e.face.position.set(Math.min(ARENA.w - 24, Math.max(24, x)), y - up < 20 ? y + up : y - up);
      e.face.scale.set(Math.min(1, e.left * 5, (EMOTE_MS.shown / 1000 - e.left) * 8));
    });
  }

  /** Above a ship, or below it where there is no room. Never past the edge. */
  private label(seat: number, x: number, y: number, up: number, alpha = 1): void {
    const name = this.names[seat]!;
    const half = name.width / 2 + 4;
    name.visible = true;
    name.alpha = alpha;
    name.position.set(Math.min(ARENA.w - half, Math.max(half, x)), y - up < 12 ? y + up : y - up);
  }

  /** The others' ships were guessed wrong by this much. */
  jumped(jumps: readonly { x: number; y: number }[], seat: number): void {
    jumps.forEach(({ x, y }, i) => {
      const g = this.glides[i];
      if (!g || i === seat) return;
      g.x += x;
      g.y += y;
      if (Math.hypot(g.x, g.y) > GLIDE) g.x = g.y = 0;
    });
  }

  show(events: readonly FightEvent[]): void {
    for (const { type, seat, x, y, size } of events) {
      const color = this.colors[seat] ?? WHITE;
      switch (type) {
        case 'shot': this.burst(x, y, color, 2, 5); break;
        case 'dash': this.ring(x, y, color, 0.5); break;
        case 'back': case 'enter': case 'pick': this.ring(x, y, color, 1); break;
        case 'hit': case 'bodyHit':
          this.burst(x, y, color, 8, 4);
          if (type === 'hit' && this.isBoss && seat !== this.bossSeat) this.scored(x, y, size);
          break;
        case 'weak': this.burst(x, y, GOLD, 10, 6); break;
        case 'bodyDown':
          this.burst(x, y, color, 20, 6);
          this.backdrop.wave(x, y, 10);
          break;
        case 'down':
          this.burst(x, y, color, 50, 9);
          this.ring(x, y, color, 1.8);
          this.backdrop.wave(x, y, 24);
          if (seat === this.bossSeat) this.bossDies(x, y);
          break;
        case 'blast':
          this.burst(x, y, color, 24, 8);
          this.ring(x, y, color, size / 56);
          this.backdrop.wave(x, y, 18);
          break;
        case 'blocked': case 'shield': this.ring(x, y, WHITE, 0.6); break;
        case 'core': case 'steal': this.burst(x, y, GOLD, 8, 3); break;
        case 'bank':
          this.burst(x, y, GOLD, 26, 7);
          this.ring(x, y, GOLD, 1.2);
          break;
        case 'ring': this.ring(x, y, color, 1.3); break;
        case 'stun': this.burst(x, y, WHITE, 16, 7); break;
        case 'half': this.ring(x, y, RED, 4); break;
        case 'gold':
          this.burst(x, y, GOLD, 40, 8);
          this.ring(x, y, GOLD, 2);
          break;
        case 'ult':
          this.backdrop.wave(x, y, 26);
          for (const k of [1, 0.6]) this.ring(x, y, this.ships[seat] === 'longshot' ? ICE : color, (size / 56) * k);
          this.burst(x, y, color, 36, 11);
          break;
        default:
      }
    }
  }

  private scored(x: number, y: number, damage: number): void {
    const text = this.text(String(Math.round(damage)), 26, GOLD);
    text.position.set(x, y - 30);
    this.scores.push({ text, left: 0.8 });
    this.ring(x, y, WHITE, 0.8);
  }

  private drawScores(dt: number): void {
    this.scores = this.scores.filter((s) => {
      s.left -= dt;
      s.text.y -= dt * 50;
      s.text.alpha = Math.min(1, s.left * 3);
      if (s.left <= 0) s.text.destroy();
      return s.left > 0;
    });
  }

  /** Everybody else plays on, so here time does not slow down for it. */
  private bossDies(x: number, y: number): void {
    this.due = BOSS_BLASTS.map(([left, away], i) => ({
      left,
      go: () => {
        const [bx, by] = [x + Math.cos(i * 2.4) * away, y + Math.sin(i * 2.4) * away];
        for (const color of [RED, GOLD, WHITE]) this.burst(bx, by, color, away ? 16 : 45, away ? 9 : 17);
        this.ring(bx, by, GOLD, away ? 2.4 : 7);
        this.backdrop.wave(bx, by, away ? 14 : 40);
      },
    }));
  }

  /** share: how far between the last tick and the next one. dt: seconds since the last frame. */
  draw(f: Fight, seat: number, share: number, dt: number): void {
    const { pools, floor, over } = this;
    this.time += dt;
    for (const d of this.due) d.left -= dt;
    const now = this.due.filter((d) => d.left <= 0);
    this.due = this.due.filter((d) => d.left > 0);
    for (const d of now) d.go();
    this.backdrop.draw(dt, f.ships[seat]!);
    for (const pool of this.all) pool.begin();
    for (const name of this.names) name.visible = false;
    this.arena.drawPlace(f.scene, f.tick + share);
    floor.clear();
    over.clear();
    const fade = Math.exp(-dt * 14);
    for (const g of this.glides) {
      g.x *= fade;
      g.y *= fade;
    }
    if (f instanceof Possession) this.edge(f);
    else if (f instanceof Heist) this.vaults(f, seat);
    else if (f instanceof Boss) this.bossFloor(f, seat);
    this.mines(f, seat);
    this.beams(f, share);
    for (const b of f.bodies) this.body(f, b, seat, share);
    for (const s of f.ships) this.ship(f, s, seat, share);
    for (const s of f.shots) {
      const shot = pools[s.ball ? 'ball' : 'streak'].next();
      shot.position.set(s.x - s.vx * (1 - share), s.y - s.vy * (1 - share));
      shot.rotation = Math.atan2(s.vy, s.vx);
      shot.scale.set((0.5 * s.radius) / (s.ball ? BULLET.radius : BULLET.radius + BULLET.wider));
      shot.tint = this.colors[s.seat] ?? RED;
    }
    this.drawSparks(dt);
    this.drawScores(dt);
    this.camera.follow(this.at(f.ships[seat]!, seat, share), dt);
    this.camera.apply(this.app);
    this.pointers(f, seat, share);
    this.darkness(f, seat, share);
    this.drawEmotes(f, seat, share, dt);
    for (const pool of this.all) pool.end();
    this.app.render();
  }

  /** Towards everybody and every core that is past the edge of the view, but not those who hide. */
  private pointers(f: Fight, seat: number, share: number): void {
    const { side } = f.ships[seat]!;
    for (const s of f.ships) {
      if (s.in && !s.gone && s.seat !== seat && (!s.cloak || s.side === side)) this.camera.pointAt(this.over, this.at(s, seat, share), this.colors[s.seat]!);
    }
    if (f instanceof Heist) for (const c of f.cores) this.camera.pointAt(this.over, c, GOLD);
  }

  private at(s: Ship, seat: number, share: number): { x: number; y: number } {
    const g = s.seat === seat ? null : this.glides[s.seat];
    return { x: between(s.fromX, s.x, share) + (g?.x ?? 0), y: between(s.fromY, s.y, share) + (g?.y ?? 0) };
  }

  private bar(x: number, y: number, width: number, share: number, color: number): void {
    const left = Math.min(ARENA.w - width, Math.max(0, x - width / 2));
    // At the very top it goes under the ship.
    const top = y < 2 ? y + 66 : y;
    this.over.rect(left, top, width, 5).fill({ color: LINE });
    if (share > 0) this.over.rect(left, top, width * Math.min(1, share), 5).fill({ color });
  }

  private ship(f: Fight, s: Ship, seat: number, share: number): void {
    const { x, y } = this.at(s, seat, share);
    const color = this.colors[s.seat]!;
    if (s.gone) return;
    if (s.still > 0) this.over.circle(x, y, s.radius + 13).fill({ color: ICE, alpha: 0.18 }).stroke({ width: 3, color: ICE, alpha: 0.9 });
    if (f instanceof Boss && s.seat === f.boss) {
      if (!s.in) return;
      this.boss(f, s, x, y, color);
      this.label(s.seat, x, y, BOSS.radius + 32);
      return;
    }
    if (f instanceof Possession && f.souls[s.seat]!.state !== 'alive') {
      const soul = f.souls[s.seat]!;
      if (soul.state === 'out' || f.phase !== 'play') return;
      if (soul.holds < 0) {
        const wisp = this.pools.ghost.next();
        wisp.position.set(x, y + Math.sin(this.time * 4) * 3);
        wisp.scale.set(0.5);
        wisp.tint = color;
        wisp.alpha = s.seat === seat ? 0.95 : 0.4;
      }
      this.label(s.seat, x, y, soul.holds < 0 ? 34 : 48, s.seat === seat ? 1 : 0.6);
      if (s.seat === seat && soul.wait === 0 && soul.holds < 0) {
        const near = f.within(seat);
        if (near) this.over.circle(near.x, near.y, 30 + Math.sin(this.time * 8) * 3).stroke({ width: 3, color });
      }
      return;
    }
    if (!s.in) {
      if (f instanceof Boss) this.downed(s, x, y, color);
      return;
    }
    // Vanished: rivals see nothing but what it carries.
    const hidden = s.cloak > 0 && s.side !== f.ships[seat]!.side;
    if (s.gold) this.golden(x, y + 34);
    if (hidden) return;
    const sprite = this.hulls[this.ships[s.seat]!].plain.next();
    sprite.position.set(x, y);
    sprite.rotation = radians(s.aim);
    sprite.scale.set(0.5);
    sprite.tint = color;
    sprite.alpha = s.cloak > 0 ? 0.3 : s.safe > 6 && f.phase === 'play' ? 0.5 + Math.sin(this.time * 20) * 0.2 : 1;
    for (const b of f.blades(s)) {
      const blade = this.pools.blade.next();
      blade.position.set(b.x + x - s.x, b.y + y - s.y);
      blade.rotation = this.time * 12;
      blade.scale.set(0.45);
      blade.tint = color;
    }
    if (gearLevel(s.picks, 'shield') && s.shield === 0) this.over.circle(x, y, 24).stroke({ width: 2, color: WHITE, alpha: 0.7 });
    for (let i = 0; i < s.load; i++) this.carried(x + (i - (s.load - 1) / 2) * 16, y + 28);
    if (f instanceof Heist && s.work > 0) this.dial(x, y, 30, s.work / HEIST.raid, GOLD);
    this.bar(x, y - 36, 48, s.health / s.most, color);
    this.label(s.seat, x, y, 48);
  }

  /** The heavy one. */
  private golden(x: number, y: number): void {
    const core = this.pools.core.next();
    core.position.set(x, y);
    core.scale.set(0.95 + 0.08 * Math.sin(this.time * 6));
    core.rotation = this.time;
    core.tint = GOLD;
    this.over.circle(x, y, 26 + 3 * Math.sin(this.time * 6)).stroke({ width: 3, color: GOLD, alpha: 0.6 });
  }

  private carried(x: number, y: number): void {
    const core = this.pools.core.next();
    core.position.set(x, y);
    core.scale.set(0.24);
    core.rotation = 0;
    core.tint = GOLD;
  }

  private dial(x: number, y: number, radius: number, share: number, color: number): void {
    const from = -Math.PI / 2;
    this.over.moveTo(x, y - radius).arc(x, y, radius, from, from + Math.PI * 2 * Math.min(1, share)).stroke({ width: 4, color });
  }

  /** Waiting for a friend. */
  private downed(s: Ship, x: number, y: number, color: number): void {
    const sprite = this.hulls[this.ships[s.seat]!].hollow.next();
    sprite.position.set(x, y);
    sprite.rotation = radians(s.aim);
    sprite.scale.set(0.5);
    sprite.tint = color;
    sprite.alpha = 0.7;
    this.over.circle(x, y, BOSS.revive.reach).stroke({ width: 2, color, alpha: 0.3 + 0.2 * Math.sin(this.time * 6) });
    this.dial(x, y, 28, s.work / BOSS.revive.ticks, color);
    this.label(s.seat, x, y, 42);
  }

  private body(f: Fight, b: Body, seat: number, share: number): void {
    const x = between(b.fromX, b.x, share);
    const y = between(b.fromY, b.y, share);
    const color = this.colors[b.seat] ?? ASLEEP;
    if (b.kind === 'cage') {
      const left = b.health / b.most;
      this.over.circle(x, y, b.radius).stroke({ width: 5, color: RED, alpha: 0.35 + 0.65 * left });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        this.over.moveTo(x + Math.cos(a) * b.radius, y + Math.sin(a) * b.radius).lineTo(x + Math.cos(a) * (b.radius - 14), y + Math.sin(a) * (b.radius - 14));
      }
      this.over.stroke({ width: 5, color: RED, alpha: 0.4 + 0.6 * left });
      this.bar(x, y - b.radius - 14, 70, left, RED);
      return;
    }
    if (b.still > 0) this.over.circle(x, y, b.radius + 12).stroke({ width: 3, color: ICE, alpha: 0.9 });
    if (isHelper(b)) {
      // Rivals must not be able to tell a decoy from the real thing.
      const fake = b.kind === 'decoy' && b.side !== f.ships[seat]!.side;
      const hull = this.hulls[this.ships[b.seat]!];
      const sprite = (b.kind === 'decoy' && !fake ? hull.hollow : hull.plain).next();
      sprite.position.set(x, y);
      sprite.rotation = radians(b.aim);
      sprite.scale.set(0.5);
      sprite.tint = color;
      sprite.alpha = fake ? 1 : 0.65;
      if (!fake) return;
      const s = f.ships[b.seat]!;
      this.bar(x, y - 36, 48, s.health / s.most, color);
      this.label(b.seat, x, y, 48);
      return;
    }
    if (f instanceof Possession) {
      if (b.wait > 0) return;
      const sprite = this.pools[b.kind as 'chaser' | 'sniper' | 'mine' | 'laser'].next();
      sprite.position.set(x, y);
      sprite.scale.set(0.5);
      sprite.rotation = b.kind === 'chaser' ? radians(b.aim) : 0;
      sprite.tint = color;
      sprite.alpha = b.seat < 0 ? 0.45 : 1;
      if (!b.solid) return;
      this.bar(x, y - 36, 44, b.health / b.most, color);
      if (b.kind === 'sniper') {
        const a = radians(b.aim);
        this.over.moveTo(x, y).lineTo(x + Math.cos(a) * 1500, y + Math.sin(a) * 1500)
          .stroke({ width: b.act ? 3 : 1, color, alpha: b.act ? 0.9 : 0.2 });
      }
      return;
    }
    if (!b.solid) return;
    const kind = b.kind === 'minion' ? 'chaser' : b.kind === 'guard' ? 'guard' : 'past';
    const sprite = (kind === 'past' ? this.hulls[this.ships[b.seat]!].hollow : this.pools[kind]).next();
    sprite.position.set(x, y);
    sprite.scale.set(b.kind === 'guard' ? 0.75 : 0.5);
    sprite.rotation = kind === 'guard' ? 0 : radians(b.aim);
    sprite.tint = f instanceof Boss ? RED : color;
    sprite.alpha = b.side === f.ships[seat]!.side ? 0.6 : 0.9;
    if (b.health < b.most) this.bar(x, y - 28, 34, b.health / b.most, f instanceof Boss ? RED : color);
    if (b.load) this.carried(x, y + 24);
  }

  private mines(f: Fight, seat: number): void {
    for (const m of f.mines) {
      const own = f.ships[seat]!.side === m.side;
      if (m.hidden && !own && m.arm === 0) continue;
      const color = this.colors[m.seat] ?? RED;
      const mine = this.pools.mine.next();
      mine.position.set(m.x, m.y);
      mine.scale.set(0.42);
      mine.tint = color;
      mine.alpha = m.hidden && !own ? 0.35 : m.fuse >= 0 ? 1 : 0.7 + 0.3 * Math.sin(this.time * 8);
      if (m.fuse >= 0) this.floor.circle(m.x, m.y, m.blast).fill({ color, alpha: 0.12 }).stroke({ width: 3, color, alpha: 0.9 });
    }
  }

  private beams(f: Fight, share: number): void {
    for (const b of f.beams) {
      const s = f.ships[b.seat]!;
      const body = f instanceof Boss ? { x: between(s.fromX, s.x, share), y: between(s.fromY, s.y, share) } : b;
      const a = radians(b.aim);
      const color = this.colors[b.seat] ?? RED;
      const line = () => this.floor.moveTo(body.x, body.y).lineTo(body.x + Math.cos(a) * 1500, body.y + Math.sin(a) * 1500);
      if (b.warn > 0) {
        line().stroke({ width: 3, color, alpha: 0.35 + 0.35 * Math.sin(this.time * 24) });
        continue;
      }
      line().stroke({ width: BEAM_WIDTH * 3.4, color, alpha: 0.25 });
      line().stroke({ width: BEAM_WIDTH * 2, color, alpha: 0.9 });
      line().stroke({ width: BEAM_WIDTH * 0.8, color: WHITE });
    }
  }

  private edge(f: Possession): void {
    const { x, y } = f.edge;
    if (x >= ARENA.w / 2) return;
    const [left, top] = [ARENA.w / 2 - x, ARENA.h / 2 - y];
    const pulse = 0.2 + 0.05 * Math.sin(this.time * 5);
    this.floor.rect(0, 0, ARENA.w, top).rect(0, ARENA.h - top, ARENA.w, top)
      .rect(0, top, left, y * 2).rect(ARENA.w - left, top, left, y * 2).fill({ color: RED, alpha: pulse });
    this.floor.rect(left, top, x * 2, y * 2).stroke({ width: 4, color: RED });
  }

  private vaults(f: Heist, seat: number): void {
    f.vaults.forEach((cores, side) => {
      const { x, y } = Heist.vault(side);
      const color = side === f.ships[seat]!.side ? YOU : RIVALS[0]!;
      this.floor.circle(x, y, HEIST.vault.radius).fill({ color: dim(color, 0.16) }).stroke({ width: 4, color, alpha: 0.9 });
      // What is in it, so that you can see it fill up.
      for (let i = 0; i < Math.min(cores, 60); i++) {
        const [a, r] = [i * 2.4, 8 + Math.sqrt(i) * 8.6];
        this.floor.rect(x + Math.cos(a) * r - 3, y + Math.sin(a) * r - 3, 6, 6);
      }
      if (cores) this.floor.fill({ color: GOLD, alpha: 0.4 });
      const count = (this.counts[side] ??= this.text('', 44, WHITE, this.marks));
      const text = cores ? String(cores) : '';
      if (count.text !== text) count.text = text;
      count.position.set(x, y);
    });
    HEIST.nodes.forEach(([x, y], i) => {
      if (f.nodes[i]! < 0) return;
      this.floor.circle(x, y, 20).stroke({ width: 2, color: LINE });
      const from = -Math.PI / 2;
      this.floor.moveTo(x, y - 20).arc(x, y, 20, from, from + Math.PI * 2 * (1 - f.nodes[i]! / HEIST.refill)).stroke({ width: 3, color: GOLD, alpha: 0.5 });
    });
    const { gold } = f;
    if (gold.seat < 0 && !gold.banked) {
      if (gold.wait === 0) this.golden(gold.x, gold.y);
      else if (gold.wait <= HEIST.gold.warn) this.floor.circle(gold.x, gold.y, 30 + gold.wait / 2).stroke({ width: 4, color: GOLD, alpha: 0.5 + 0.3 * Math.sin(this.time * 12) });
    }
    for (const c of f.cores) {
      const core = this.pools.core.next();
      core.position.set(c.x, c.y);
      core.rotation = 0;
      core.scale.set(0.5 + 0.03 * Math.sin(this.time * 5 + c.x));
      core.tint = GOLD;
      core.alpha = c.node < 0 && c.left < 120 ? 0.4 + 0.4 * Math.sin(this.time * 16) : 1;
    }
  }

  private bossFloor(f: Boss, seat: number): void {
    const { hole, act } = f;
    if (hole) {
      const { radius } = BOSS.hole;
      for (let i = 0; i < 4; i++) {
        const k = 1 - ((this.time * 0.8 + i / 4) % 1);
        this.floor.circle(hole.x, hole.y, radius * k).stroke({ width: 3, color: HOLE, alpha: 0.7 * (1 - k) + 0.1 });
      }
      this.floor.circle(hole.x, hole.y, radius).stroke({ width: 2, color: HOLE, alpha: 0.3 });
      this.floor.circle(hole.x, hole.y, BOSS.hole.core).fill({ color: 0x010206 }).stroke({ width: 4, color: HOLE });
    }
    if (seat === f.boss && f.phase === 'play') this.bossAims(f);
    if (!act || act.warn <= 0) return;
    // Every attack shows itself before it comes.
    const k = 1 - act.warn / BOSS[act.id].warn;
    const boss = f.ships[f.boss]!;
    const { floor } = this;
    const flash = 0.45 + 0.35 * Math.sin(this.time * 22);
    const a = radians(act.aim);
    if (act.id === 'ring') {
      floor.circle(boss.x, boss.y, 70 + 90 * k).stroke({ width: 6, color: RED, alpha: flash });
    } else if (act.id === 'charge') {
      const [ex, ey] = [act.x + Math.cos(a) * 1500, act.y + Math.sin(a) * 1500];
      floor.moveTo(act.x, act.y).lineTo(ex, ey).stroke({ width: BOSS.radius * 2, color: RED, alpha: 0.12 + 0.14 * k });
      floor.moveTo(act.x, act.y).lineTo(ex, ey).stroke({ width: 3, color: RED, alpha: flash });
    } else if (act.id === 'hole') {
      floor.circle(act.x, act.y, BOSS.hole.radius).stroke({ width: 3, color: HOLE, alpha: 0.5 });
      floor.circle(act.x, act.y, BOSS.hole.radius * k).stroke({ width: 4, color: HOLE, alpha: flash });
    }
    else if (act.id === 'cage') {
      floor.circle(act.x, act.y, BOSS.cage.radius).fill({ color: RED, alpha: 0.1 + 0.15 * k }).stroke({ width: 4, color: RED, alpha: flash });
      floor.circle(act.x, act.y, BOSS.cage.radius * (2 - k)).stroke({ width: 3, color: RED, alpha: 0.6 });
    } else if (act.id !== 'laser') {
      const color = act.id === 'dark' ? ASLEEP : act.id === 'past' ? this.colors[seat]! : RED;
      const at = act.id === 'mines' && seat === f.boss ? act : boss;
      floor.circle(at.x, at.y, BOSS.radius + 14 + 60 * (1 - k)).stroke({ width: 5, color, alpha: flash });
    }
  }

  /** What only the boss sees: where its cannon points, and who the next attack goes for. */
  private bossAims(f: Boss): void {
    const boss = f.ships[f.boss]!;
    const { cannon, radius } = BOSS;
    if (!f.act) {
      for (const side of [-1, 1]) {
        const a = radians(boss.aim + side * cannon.spread);
        const [dx, dy] = [Math.cos(a), Math.sin(a)];
        this.floor.moveTo(boss.x + dx * (radius + 20), boss.y + dy * (radius + 20)).lineTo(boss.x + dx * 520, boss.y + dy * 520);
      }
      this.floor.stroke({ width: 2, color: WHITE, alpha: 0.22 });
    }
    const target = f.marked;
    if (!target || !f.extras.some((id) => id === 'hole' || id === 'cage' || id === 'mines')) return;
    const turn = this.time * 2;
    for (let i = 0; i < 4; i++) {
      const from = turn + (i * Math.PI) / 2;
      this.floor.moveTo(target.x + Math.cos(from) * 34, target.y + Math.sin(from) * 34).arc(target.x, target.y, 34, from, from + 0.9);
    }
    this.floor.stroke({ width: 3, color: RED, alpha: 0.8 });
  }

  private boss(f: Boss, s: Ship, x: number, y: number, color: number): void {
    const { over, floor } = this;
    const { weak } = f;
    const stunned = weak.all && weak.left > 0;
    const shake = stunned || f.act?.warn ? Math.sin(this.time * 60) * 2 : 0;
    floor.poly(hexagon(x + shake, y, s.radius, radians(s.aim))).fill({ color: dim(color, 0.28) }).stroke({ width: 5, color });
    const sprite = this.pools.boss.next();
    sprite.position.set(x + shake, y);
    sprite.scale.set(0.5);
    sprite.tint = stunned ? GOLD : color;
    const a = radians(s.aim);
    over.poly([
      x + Math.cos(a) * (s.radius + 16), y + Math.sin(a) * (s.radius + 16),
      x + Math.cos(a - 0.22) * (s.radius + 3), y + Math.sin(a - 0.22) * (s.radius + 3),
      x + Math.cos(a + 0.22) * (s.radius + 3), y + Math.sin(a + 0.22) * (s.radius + 3),
    ]).fill({ color });
    // The cannon is about to fire.
    if (f.gun > BOSS.cannon.rest) {
      const k = 1 - (f.gun - BOSS.cannon.rest) / BOSS.cannon.warn;
      over.circle(x + Math.cos(a) * (s.radius + 12), y + Math.sin(a) * (s.radius + 12), 6 + 10 * k).fill({ color: WHITE, alpha: 0.85 });
    }
    if (weak.left > 0) {
      const wide = stunned ? Math.PI : radians(BOSS.weak.wide);
      const middle = radians(weak.aim);
      const r = s.radius + 6;
      over.moveTo(x + Math.cos(middle - wide) * r, y + Math.sin(middle - wide) * r)
        .arc(x, y, r, middle - wide, middle + wide).stroke({ width: 8, color: GOLD, alpha: 0.75 + 0.25 * Math.sin(this.time * 14) });
    }
    this.bar(x, y - s.radius - 20, 96, s.health / s.most, color);
  }

  /** What the players see in a blackout. The boss sees everything. */
  private darkness(f: Fight, seat: number, share: number): void {
    this.dark.visible = f instanceof Boss && f.dark > 0 && seat !== f.boss;
    this.labels.visible = !this.dark.visible;
    if (!this.dark.visible) return;
    const c = this.shade;
    const s = f.ships[seat]!;
    const { x, y } = this.at(s, seat, share);
    const [cx, cy, r] = [x / DARK_SCALE, y / DARK_SCALE, BOSS.dark.sight / DARK_SCALE];
    c.globalCompositeOperation = 'copy';
    const g = c.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    g.addColorStop(0, 'rgba(2,3,8,0)');
    g.addColorStop(1, 'rgba(2,3,8,0.985)');
    c.fillStyle = g;
    c.fillRect(0, 0, ARENA.w / DARK_SCALE, ARENA.h / DARK_SCALE);
    this.dark.texture.source.update();
  }

  private drawSparks(dt: number): void {
    this.sparks = this.sparks.filter((p) => {
      p.life -= dt * 2.5;
      if (p.life <= 0) return false;
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      const sprite = this.pools[p.ring ? 'ring' : 'spark'].next();
      sprite.position.set(p.x, p.y);
      sprite.scale.set(p.ring ? (p.ring * (1.2 - p.life)) / 2 : 0.35 + p.life * 0.4);
      sprite.alpha = p.life;
      sprite.tint = p.color;
      return true;
    });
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
