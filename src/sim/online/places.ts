import { ARENA_RULES } from '../../config/arenas';
import { ARENA, BULLET, PLAYER } from '../../config/balance';
import { PLACES, type OnlineArenaId } from '../../config/online';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, root, sinAim, touching } from '../math';
import type { Bumper, Hand } from '../arenas';
import type { Fight, Ship, Shot } from './fight';

/** An arena of the rest of the game, for up to four ships. Plain data, like everything in a match. */
export interface Place {
  id: OnlineArenaId;
  bumpers: Bumper[];
  hands: Hand[];
  /** How far the wormholes have circled, or the belts have moved. */
  moved: number;
  /** Which way the hands or belts go, and ticks until that changes. */
  way: number;
  turnsIn: number;
}

export function createPlace(id: OnlineArenaId | null): Place | null {
  if (!id) return null;
  return {
    id, moved: 0, way: 1,
    turnsIn: id === 'clockwork' ? ARENA_RULES.clockwork.strikes : ARENA_RULES.grinder.turns,
    bumpers: id === 'bumpers' ? PLACES.bumpers.map(([x, y, radius]) => ({ x, y, radius, hits: 0, fuse: 0, rest: 0, hitAt: -99 })) : [],
    hands: id === 'clockwork'
      ? ARENA_RULES.clockwork.hands.map(([length, turn], i) => ({ length, turn, at: AIM_STEPS * (i ? 0.25 : 0.75) })) : [],
  };
}

/** 0 and 1 are a pair, and so are 2 and 3. */
export function mouthsOf(p: Place): { x: number; y: number }[] {
  const { orbitX, orbitY } = ARENA_RULES.wormholes;
  return [0, 2, 1, 3].map((quarter) => {
    const a = Math.floor(p.moved) + (quarter * AIM_STEPS) / 4 + AIM_STEPS / 8;
    return { x: ARENA.w / 2 + cosAim(a) * orbitX, y: ARENA.h / 2 + sinAim(a) * orbitY };
  });
}

/** The belt in the middle runs against the other two. */
export const laneWay = (p: Place, lane: number): number => (lane === 1 ? -p.way : p.way);

/** One tick of the arena itself. */
export function turnPlace(f: Fight, p: Place): void {
  if (p.id === 'wormholes') p.moved = (p.moved + ARENA_RULES.wormholes.turn) % AIM_STEPS;
  else if (p.id === 'bumpers') for (const b of p.bumpers) burn(f, b);
  else {
    const rules = p.id === 'clockwork' ? { every: ARENA_RULES.clockwork.strikes, warn: ARENA_RULES.clockwork.warn }
      : { every: ARENA_RULES.grinder.turns, warn: ARENA_RULES.grinder.warn };
    if (--p.turnsIn === rules.warn) f.say('warn', -1, ARENA.w / 2, ARENA.h / 2);
    if (p.turnsIn <= 0) {
      p.turnsIn = rules.every;
      p.way = -p.way;
    }
    if (p.id === 'grinder') p.moved += p.way * ARENA_RULES.grinder.speed;
    else for (const h of p.hands) sweep(f, p, h);
  }
}

function burn(f: Fight, b: Bumper): void {
  const { bullets, range, rest } = ARENA_RULES.bumpers;
  if (b.rest > 0) b.rest--;
  if (b.fuse <= 0 || --b.fuse > 0) return;
  b.rest = rest;
  for (let i = 0; i < bullets; i++) {
    const aim = Math.floor((i * AIM_STEPS) / bullets);
    const r = b.radius + 8;
    f.launch({
      side: -1, seat: -1, x: b.x + cosAim(aim) * r, y: b.y + sinAim(aim) * r, aim, speed: BULLET.speed * 0.6, left: range,
      damage: PLACES.burst, radius: BULLET.radius, ball: true,
    });
  }
  f.say('ring', -1, b.x, b.y);
}

function sweep(f: Fight, p: Place, h: Hand): void {
  h.at = (h.at + h.turn * p.way + AIM_STEPS) % AIM_STEPS;
  const [dx, dy] = [cosAim(Math.floor(h.at)), sinAim(Math.floor(h.at))];
  const { width } = ARENA_RULES.clockwork;
  for (const s of f.ships) {
    const [x, y] = [s.x - ARENA.w / 2, s.y - ARENA.h / 2];
    const along = x * dx + y * dy;
    if (!s.in || f.isHuge(s) || s.sore > 0 || along < 0 || along > h.length + s.radius || Math.abs(y * dx - x * dy) > width + s.radius - 4) continue;
    if (f.hurt(s, PLACES.hand, -1)) s.sore = PLACES.again;
  }
}

function knock(f: Fight, b: Bumper): void {
  b.hitAt = f.tick;
  f.say('bounce', -1, b.x, b.y);
  if (b.rest > 0 || b.fuse > 0 || ++b.hits < ARENA_RULES.bumpers.hits) return;
  b.hits = 0;
  b.fuse = ARENA_RULES.bumpers.warn;
  f.say('warn', -1, b.x, b.y);
}

/** What the arena does to a ship that has just moved. */
export function carry(f: Fight, p: Place, s: Ship): void {
  if (p.id === 'bumpers') {
    for (const b of p.bumpers) {
      if (!touching(s.x, s.y, s.radius, b.x, b.y, b.radius)) continue;
      const d = root(dist2(s.x, s.y, b.x, b.y)) || 1;
      const [nx, ny] = d > 1 ? [(s.x - b.x) / d, (s.y - b.y) / d] : [1, 0];
      const out = b.radius + s.radius + 0.5;
      s.x = b.x + nx * out;
      s.y = b.y + ny * out;
      s.pushX = nx * ARENA_RULES.bumpers.fling;
      s.pushY = ny * ARENA_RULES.bumpers.fling;
      s.dashTicks = 0;
      knock(f, b);
    }
  } else if (p.id === 'wormholes') {
    const mouths = mouthsOf(p);
    const at = mouths.findIndex((m) => touching(s.x, s.y, 0, m.x, m.y, ARENA_RULES.wormholes.radius));
    if (at >= 0 && !s.through) {
      f.say('enter', s.seat, s.x, s.y);
      ({ x: s.x, y: s.y } = mouths[at ^ 1]!);
      s.fromX = s.x;
      s.fromY = s.y;
      s.safe = Math.max(s.safe, ARENA_RULES.wormholes.safe);
      f.say('enter', s.seat, s.x, s.y);
    }
    s.through = at >= 0;
  } else if (p.id === 'grinder') {
    const { lanes, speed, teeth, knock: away } = ARENA_RULES.grinder;
    const lane = clamp(Math.floor((s.y / ARENA.h) * lanes), 0, lanes - 1);
    s.x = clamp(s.x + laneWay(p, lane) * speed, s.radius, ARENA.w - s.radius);
    const inward = s.x - PLAYER.radius < teeth ? 1 : s.x + PLAYER.radius > ARENA.w - teeth ? -1 : 0;
    if (inward && s.sore === 0 && f.hurt(s, PLACES.teeth, -1)) {
      s.sore = PLACES.again;
      s.pushX = inward * away;
    }
  }
}

/** Sends a bullet another way. One that goes into a wormhole comes out as three. */
export function bend(f: Fight, p: Place, s: Shot): void {
  if (s.bent >= PLACES.bends) return;
  if (p.id === 'bumpers') {
    for (const b of p.bumpers) {
      if (!touching(s.x, s.y, s.radius, b.x, b.y, b.radius)) continue;
      const d = root(dist2(s.x, s.y, b.x, b.y)) || 1;
      const [nx, ny] = [(s.x - b.x) / d, (s.y - b.y) / d];
      const into = s.vx * nx + s.vy * ny;
      if (into >= 0) continue;
      s.x = b.x + nx * (b.radius + s.radius + 0.5);
      s.y = b.y + ny * (b.radius + s.radius + 0.5);
      s.vx -= 2 * into * nx;
      s.vy -= 2 * into * ny;
      s.aim = aimAlong(s.vx, s.vy);
      s.left = Math.max(s.left, ARENA_RULES.bumpers.rangeAfter);
      s.bent++;
      knock(f, b);
    }
  } else if (p.id === 'wormholes' && s.bent === 0) {
    const { radius, fan, extraDamage, rangeAfter } = ARENA_RULES.wormholes;
    const mouths = mouthsOf(p);
    const at = mouths.findIndex((m) => touching(s.x, s.y, 0, m.x, m.y, radius));
    if (at < 0) return;
    const [from, to] = [mouths[at]!, mouths[at ^ 1]!];
    s.bent = 1;
    s.x = clamp(s.x - from.x + to.x, 1, ARENA.w - 1);
    s.y = clamp(s.y - from.y + to.y, 1, ARENA.h - 1);
    s.left = Math.max(s.left, rangeAfter);
    for (const turn of [fan, -fan]) f.launch({ ...s, aim: s.aim + turn, damage: s.damage * extraDamage });
  }
}
