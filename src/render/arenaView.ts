import { Container, Graphics } from 'pixi.js';
import { ARENAS, ARENA_RULES } from '../config/arenas';
import { ARENA } from '../config/balance';
import { Bumpers, Clockwork, Embers, Grinder, Wormholes } from '../sim/arenas';
import { laneWay, mouthsOf, type Place } from '../sim/online/places';
import type { Game } from '../sim/game';
import { dim } from './shapes';

const RED = 0xff4d5e;
/** One for each pair of wormholes. */
const PAIRS = [0xa98bff, 0x5fe8a8] as const;

const TAU = Math.PI * 2;
const radians = (aim: number): number => (aim / 1024) * TAU;

/** Everything that makes an arena more than an empty floor. */
export class ArenaView {
  /** Under cores and ships. */
  private readonly floor = new Graphics();
  /** Over them. */
  private readonly over = new Graphics();

  constructor(floor: Container, over: Container) {
    floor.addChild(this.floor);
    over.addChild(this.over);
  }

  draw(game: Game, time: number): void {
    this.floor.clear();
    this.over.clear();
    const { arena } = game;
    if (arena instanceof Bumpers) this.bumpers(arena, time);
    else if (arena instanceof Wormholes) this.wormholes(arena, time);
    else if (arena instanceof Clockwork) this.clockwork(arena, time);
    else if (arena instanceof Embers) this.embers(arena, time);
    else if (arena instanceof Grinder) this.grinder(arena, time);
  }

  /** The same for an online match, or nothing for the plain arena. */
  drawPlace(p: Place | null, time: number): void {
    this.floor.clear();
    this.over.clear();
    if (p?.id === 'bumpers') this.bumpers(p, time);
    else if (p?.id === 'wormholes') this.wormholes({ mouths: mouthsOf(p) }, time);
    else if (p?.id === 'clockwork') this.clockwork({ x: ARENA.w / 2, y: ARENA.h / 2, hands: p.hands, way: p.way, strikesIn: p.turnsIn }, time);
    else if (p) this.grinder({ laneWay: (lane) => laneWay(p, lane), moved: p.moved, turnsIn: p.turnsIn }, time);
  }

  private bumpers(t: Pick<Bumpers, 'bumpers'>, time: number): void {
    const { floor } = this;
    const { hits, warn, bullets } = ARENA_RULES.bumpers;
    const { color } = ARENAS.bumpers;
    for (const b of t.bumpers) {
      const jolt = Math.max(0, 1 - (time - b.hitAt) / 10);
      const r = b.radius + jolt * 5;
      const bursting = b.fuse > 0;
      const blink = bursting && Math.sin(time * 0.9) > 0;
      const tone = blink ? 0xffffff : bursting ? RED : color;
      floor.circle(b.x, b.y, r + 5).stroke({ width: 10, color: tone, alpha: 0.13 + jolt * 0.25 })
        .circle(b.x, b.y, r).fill({ color: dim(tone, bursting ? 0.35 : 0.12 + jolt * 0.3) })
        .stroke({ width: 4, color: tone })
        .circle(b.x, b.y, r * 0.38).fill({ color: tone, alpha: 0.45 + jolt * 0.5 });
      // It fills up with every hit.
      if (b.hits > 0 && !bursting) {
        const full = b.hits / hits;
        floor.moveTo(b.x, b.y - r * 0.7).arc(b.x, b.y, r * 0.7, -Math.PI / 2, -Math.PI / 2 + TAU * full)
          .stroke({ width: 7, color: full > 0.7 ? RED : 0xffd166, alpha: 0.95 });
      }
      if (!bursting) continue;
      // Where the bullets will go.
      const k = 1 - b.fuse / warn;
      for (let i = 0; i < bullets; i++) {
        const a = (i / bullets) * TAU;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        floor.moveTo(b.x + c * (r + 8), b.y + s * (r + 8)).lineTo(b.x + c * (r + 20 + 70 * k), b.y + s * (r + 20 + 70 * k));
      }
      floor.stroke({ width: 2.5, color: RED, alpha: 0.4 + 0.5 * k });
    }
  }

  private wormholes(t: Pick<Wormholes, 'mouths'>, time: number): void {
    const { floor } = this;
    const { radius } = ARENA_RULES.wormholes;
    const { mouths } = t;
    for (const [i, color] of PAIRS.entries()) {
      const [a, b] = [mouths[i * 2]!, mouths[i * 2 + 1]!];
      // Dots run along the way through, so you see which two belong together.
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      for (let d = radius + ((time * 1.4) % 46); d < long - radius; d += 46) {
        floor.circle(a.x + ((b.x - a.x) * d) / long, a.y + ((b.y - a.y) * d) / long, 1.8);
      }
      floor.fill({ color, alpha: 0.4 });
      for (const m of [a, b]) {
        floor.circle(m.x, m.y, radius + 7).stroke({ width: 12, color, alpha: 0.14 })
          .circle(m.x, m.y, radius).fill({ color: 0x03040a }).stroke({ width: 3.5, color, alpha: 0.95 });
        for (let arm = 0; arm < 3; arm++) {
          const from = -time / 16 + (arm * TAU) / 3;
          floor.moveTo(m.x + Math.cos(from) * (radius - 5), m.y + Math.sin(from) * (radius - 5));
          for (let k = 1; k <= 8; k++) {
            const r = (radius - 5) * (1 - k / 9);
            floor.lineTo(m.x + Math.cos(from + k * 0.36) * r, m.y + Math.sin(from + k * 0.36) * r);
          }
        }
        floor.stroke({ width: 2.5, color, alpha: 0.75 });
      }
    }
  }

  private clockwork(t: Pick<Clockwork, 'x' | 'y' | 'hands' | 'way' | 'strikesIn'>, time: number): void {
    const { floor, over } = this;
    const { width, strikes, warn } = ARENA_RULES.clockwork;
    const { color } = ARENAS.clockwork;
    const { x, y } = t;
    for (const h of t.hands) floor.circle(x, y, h.length).stroke({ width: 1.5, color, alpha: 0.16 });
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * TAU;
      const [from, to] = [i % 5 ? 318 : 300, 330];
      floor.moveTo(x + Math.cos(a) * from, y + Math.sin(a) * from).lineTo(x + Math.cos(a) * to, y + Math.sin(a) * to);
    }
    floor.stroke({ width: 2, color, alpha: 0.3 });

    const turning = t.strikesIn <= warn;
    const blink = turning && Math.sin(time * 0.7) > 0;
    for (const h of t.hands) {
      const a = radians(h.at);
      const way = Math.sign(h.turn) * t.way * (blink ? -1 : 1);
      // A fading fan on the side it is moving to. It flips before the hand does.
      for (let i = 1; i <= 4; i++) {
        const to = a + way * i * 0.055;
        floor.moveTo(x, y).arc(x, y, h.length, Math.min(a, to), Math.max(a, to)).lineTo(x, y)
          .fill({ color: blink ? 0xffffff : color, alpha: 0.055 });
      }
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      const [ex, ey] = [x + dx * h.length, y + dy * h.length];
      for (const [w, tone, alpha] of [[width * 4.5, color, 0.2], [width * 2, blink ? 0xffffff : color, 0.95], [width * 0.6, 0xffffff, 1]] as const) {
        over.moveTo(x, y).lineTo(ex, ey).stroke({ width: w, color: tone, alpha, cap: 'round' });
      }
    }
    over.circle(x, y, 20).fill({ color: 0x0d1122 }).stroke({ width: 3, color })
      .moveTo(x, y - 12).arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.01, t.strikesIn / strikes))
      .stroke({ width: 5, color: turning ? 0xffffff : 0xffd166 });
  }

  private embers(t: Embers, time: number): void {
    const { floor } = this;
    const { lights, radius } = ARENA_RULES.embers;
    const { color } = ARENAS.embers;
    for (const [i, e] of t.embers.entries()) {
      if (e.age < lights) {
        floor.circle(e.x, e.y, 3 + 3 * Math.max(0, e.age / lights)).fill({ color, alpha: 0.35 });
        continue;
      }
      const left = Math.min(1, (t.life - e.age) / 40);
      const flicker = Math.sin(time / 4 + i * 1.7) * 2.5;
      floor.circle(e.x, e.y, (radius + 9 + flicker) * left).fill({ color, alpha: 0.24 })
        .circle(e.x, e.y, (radius + 2 + flicker * 0.4) * left).fill({ color, alpha: 0.95 })
        .circle(e.x, e.y - 1, radius * 0.5 * left).fill({ color: 0xffe9a8 });
    }
  }

  private grinder(t: Pick<Grinder, 'laneWay' | 'moved' | 'turnsIn'>, time: number): void {
    const { floor, over } = this;
    const { lanes, teeth, warn } = ARENA_RULES.grinder;
    const { color } = ARENAS.grinder;
    const high = ARENA.h / lanes;
    const turning = t.turnsIn <= warn;
    const blink = turning && Math.sin(time * 0.7) > 0;
    for (let lane = 0; lane < lanes; lane++) {
      const way = t.laneWay(lane);
      const y = lane * high;
      if (lane > 0) floor.moveTo(0, y).lineTo(ARENA.w, y).stroke({ width: 2, color, alpha: 0.4 });
      const moved = (lane === 1 ? -1 : 1) * t.moved;
      // Chevrons ride along, and point the other way just before the belt turns.
      const points = (blink ? -way : way) * 13;
      for (let x = ((moved % 106) + 106) % 106; x < ARENA.w; x += 106) {
        for (const at of [y + high * 0.27, y + high * 0.73]) floor.moveTo(x - points, at - 17).lineTo(x + points * 0.4, at).lineTo(x - points, at + 17);
      }
      floor.stroke({ width: 5, color: blink ? 0xffffff : color, alpha: blink ? 0.5 : 0.17 });
    }
    const size = 30;
    for (const [wall, into] of [[0, 1], [ARENA.w, -1]] as const) {
      over.rect(into > 0 ? 0 : ARENA.w - 9, 0, 9, ARENA.h).fill({ color: RED, alpha: 0.85 });
      for (let lane = 0; lane < lanes; lane++) {
        const roll = (time * 1.6 * (lane % 2 ? 1 : -1)) % size;
        for (let y = lane * high + ((roll + size) % size) - size; y < (lane + 1) * high; y += size) {
          const [top, bottom] = [Math.max(lane * high, y), Math.min((lane + 1) * high, y + size)];
          if (bottom - top < 8) continue;
          over.poly([wall + into * 6, top, wall + into * (teeth + 4), (top + bottom) / 2, wall + into * 6, bottom]);
        }
      }
      over.fill({ color: 0xffd7a0, alpha: 0.95 }).stroke({ width: 1.5, color: RED });
    }
  }
}
