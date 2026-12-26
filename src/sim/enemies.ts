import { GHOST, SCORE } from '../config/balance';
import { TITAN } from '../config/bosses';
import { BRAIN, CROWD, ENEMIES, ownerOf, type EnemyId } from '../config/enemies';
import { SURPRISE } from '../config/surprises';
import type { Game, Ghost } from './game';
import { AIM_STEPS, aimAlong, aimOff, clamp, cosAim, dist2, sinAim, touching, turnAim } from './math';

/** The part of a ghost that only the computer-controlled ones have. */
export interface Npc {
  kind: EnemyId;
  /** Half of a Splitter. */
  small: boolean;
  tough: number;
  /** Pixels per tick. */
  speed: number;
  phase: 'roam' | 'aim' | 'lunge' | 'rest' | 'stunned';
  /** Ticks left of the phase, or until the next shot. */
  left: number;
  /** Shots a Sniper has left in this burst. */
  burst: number;
  /** What the front shield of a Shielder can still take, and what it could at first. */
  shield: number;
  maxShield: number;
  /** What a Thief is making off with. */
  carrying: 'core' | 'bullet' | null;
}

/** An enemy about to appear, so nothing ever turns up without a warning. */
export interface Arrival {
  kind: EnemyId;
  x: number;
  y: number;
  left: number;
}

type Flown = Ghost & { npc: Npc };
export const isNpc = (g: Ghost): g is Flown => g.npc !== null;

export function addEnemy(game: Game, kind: EnemyId, x: number, y: number, small = false): Flown {
  const e = ENEMIES[kind];
  const { tougher } = BRAIN;
  const tough = game.crowd?.tough ?? 0;
  const hp = Math.round((small ? BRAIN.small.hp : e.hp) * (1 + tougher.hp * tough));
  const g = game.createGhost('npc', null, small ? BRAIN.small.radius : e.radius, hp);
  const speed = (small ? BRAIN.small.speed : e.speed) * (1 + tougher.speed * Math.min(tough, tougher.fastest)) * game.difficulty.enemyPace;
  const shield = kind === 'shielder' ? Math.round(BRAIN.shielder.shield * (1 + tougher.hp * tough)) : 0;
  const npc: Npc = {
    kind, small, tough, speed, phase: 'roam', carrying: null, shield, maxShield: shield,
    // Not all at once: that would be one big volley.
    left: 40 + Math.floor(game.rng.next() * 60), burst: 0,
  };
  const near = game.nearestBody(x, y);
  Object.assign(g, {
    npc, x, y, round: ownerOf(kind), shielded: kind === 'hunter', aim: aimAlong(near.x - x, near.y - y),
  });
  game.ghosts.push(g);
  return g as Flown;
}

/** The first of a round are there from the start, where you can see them during the countdown. */
export function beginCrowd(game: Game): void {
  game.arrivals = [];
  game.nextArrival = CROWD.pause;
  if (!game.crowd) return;
  const first = Math.ceil(game.crowd.size / 2);
  for (let i = 0; i < first; i++) {
    const a = plan(game);
    if (a) addEnemy(game, a.kind, a.x, a.y);
  }
}

/** Without a clock, someone new shows up at once, however full the arena is. */
export function announceNew(game: Game): void {
  for (const kind of Object.keys(game.crowd?.kinds ?? {}) as EnemyId[]) {
    if (ENEMIES[kind].from === game.round) game.arrivals.push({ kind, ...freeSpot(game), left: CROWD.warn });
  }
}

/** Fills up the crowd at once, and then some. */
export function summon(game: Game, more: number): void {
  for (let i = 0; i < 12; i++) {
    const a = plan(game, more);
    if (!a) return;
    game.arrivals.push(a);
  }
}

function plan(game: Game, more = 0): Arrival | null {
  const { crowd } = game;
  if (!crowd) return null;
  const here: EnemyId[] = [
    ...game.ghosts.filter((g) => g.alive && isNpc(g) && !g.npc.small).map((g) => g.npc!.kind),
    ...game.arrivals.map((a) => a.kind),
  ];
  if (here.length >= crowd.size + more) return null;
  const open = (Object.keys(crowd.kinds) as EnemyId[]).filter(
    (id) => id !== 'mine' && here.filter((k) => k === id).length < crowd.kinds[id]! + more,
  );
  if (open.length === 0) return null;
  const kind = open[Math.floor(game.rng.next() * open.length)]!;
  return { kind, ...freeSpot(game), left: CROWD.warn };
}

function freeSpot(game: Game): { x: number; y: number } {
  const { x0, y0, x1, y1 } = game.field;
  const m = 40;
  let x = 0;
  let y = 0;
  for (let i = 0; i < 24; i++) {
    x = game.rng.range(x0 + m, x1 - m);
    y = game.rng.range(y0 + m, y1 - m);
    const free = game.bodies.every((b) => dist2(x, y, b.x, b.y) >= CROWD.minDist * CROWD.minDist);
    if (free && !game.avoids(x, y)) break;
  }
  return { x, y };
}

const pauseOf = (game: Game, ticks: number): number => ticks / (1 + CROWD.hurry * (game.crowd?.tough ?? 0));

function stepCrowd(game: Game): void {
  const { rate } = game;
  game.nextArrival -= rate;
  if (game.nextArrival <= 0) {
    game.nextArrival = pauseOf(game, CROWD.pause);
    const a = plan(game);
    if (a) game.arrivals.push(a);
  }
  const due: Arrival[] = [];
  game.arrivals = game.arrivals.filter((a) => {
    a.left -= rate;
    if (a.left <= 0) due.push(a);
    return a.left > 0;
  });
  for (const a of due) {
    const { x0, y0, x1, y1 } = game.field; // the walls may have moved since
    const g = addEnemy(game, a.kind, clamp(a.x, x0 + 20, x1 - 20), clamp(a.y, y0 + 20, y1 - 20));
    game.events.push({ type: 'arrived', x: g.x, y: g.y, round: g.round });
  }
}

export function stepEnemies(game: Game): void {
  if (game.crowd) stepCrowd(game);
  const npcs = game.ghosts.filter((g): g is Flown => g.alive && isNpc(g) && g.ally === 0);
  const { rate } = game;
  for (const g of npcs) {
    const { x, y } = g;
    g.npc.left -= rate;
    if (rages(game, g)) rage(game, g);
    else BRAINS[g.npc.kind](game, g);
    g.x += g.pushX * rate;
    g.y += g.pushY * rate;
    g.pushX *= 1 - 0.12 * rate;
    g.pushY *= 1 - 0.12 * rate;
    // A crowd that stacks up looks like one enemy and dies like one.
    for (const o of npcs) {
      if (o === g || !o.alive || dist2(g.x, g.y, o.x, o.y) >= BRAIN.apart * BRAIN.apart) continue;
      go(g, aimAlong(g.x - o.x, g.y - o.y), 0.7 * rate);
    }
    if (g.npc.carrying) game.carried(g);
    const f = game.field;
    g.x = clamp(g.x, f.x0 + g.radius, f.x1 - g.radius);
    g.y = clamp(g.y, f.y0 + g.radius, f.y1 - g.radius);
    g.vx = g.x - x;
    g.vy = g.y - y;
  }
}

function go(g: Ghost, aim: number, distance: number): void {
  g.x += cosAim(aim) * distance;
  g.y += sinAim(aim) * distance;
}

const towards = (g: Ghost, o: { x: number; y: number }): number => aimAlong(o.x - g.x, o.y - g.y);

/** You, or whatever the arena has between here and you that gets it there sooner. */
function wayTo(game: Game, g: Ghost): { x: number; y: number } {
  const you = game.nearestBody(g.x, g.y);
  return game.arena?.route(g, you) ?? you;
}

function chase(game: Game, g: Flown, turn: number, speed = g.npc.speed): void {
  g.aim = turnAim(g.aim, towards(g, wayTo(game, g)), Math.ceil(turn * game.rate));
  go(g, g.aim, speed * game.rate);
}

/** One that is carrying something gets away with it, and one that reels cannot. */
const rages = (game: Game, g: Flown): boolean =>
  !!game.surprises?.raging && g.npc.kind !== 'hunter' && g.npc.phase !== 'stunned' && !g.npc.carrying;

/** Whatever it usually does, it now comes straight at you. */
function rage(game: Game, g: Flown): void {
  const { speed, faster, turn } = SURPRISE.rage;
  g.npc.phase = 'roam';
  // No volley from everyone the moment it is over.
  g.npc.left = Math.max(g.npc.left, 30);
  chase(game, g, turn, Math.max(g.npc.speed * faster, speed * game.difficulty.enemyPace));
}

/** A slow shot straight ahead, or a fan of them from the tougher ones. */
function fire(game: Game, g: Flown, range: number, fan = g.npc.tough >= BRAIN.tougher.armed): void {
  const count = fan ? BRAIN.tougher.fan : 1;
  for (let i = 0; i < count; i++) {
    const aim = (g.aim + (i - (count - 1) / 2) * BRAIN.tougher.spread) & (AIM_STEPS - 1);
    game.addBullet(g.x, g.y, aim, { hostile: true, owner: g.round, range, pace: shotPace(g) });
  }
  game.events.push({ type: 'shot', x: g.x, y: g.y, aim: g.aim, hostile: true });
}
const shotPace = (g: Flown): number =>
  1 + BRAIN.tougher.shots * Math.min(g.npc.tough, BRAIN.tougher.fastest);

const BRAINS: Record<EnemyId, (game: Game, g: Flown) => void> = {
  chaser(game, g) {
    const { turn, every, range } = BRAIN.chaser;
    chase(game, g, turn);
    if (g.npc.tough < BRAIN.tougher.armed || g.npc.small || g.npc.left > 0) return;
    g.npc.left = every;
    fire(game, g, range, false);
  },

  sniper(game, g) {
    const { near, far, turn, aim, lock, rest, again, pace, range, radius } = BRAIN.sniper;
    const { npc } = g;
    const goal = game.nearestBody(g.x, g.y);
    if (npc.phase === 'aim') {
      // The line follows you, then holds still for a moment. That is when to move.
      if (npc.left > lock) g.aim = turnAim(g.aim, towards(g, goal), Math.ceil(turn * game.rate));
      if (npc.left > 0) return;
      game.addBullet(g.x, g.y, g.aim, { hostile: true, owner: g.round, range, pace: pace * shotPace(g), radius });
      game.events.push({ type: 'shot', x: g.x, y: g.y, aim: g.aim, hostile: true });
      if (npc.burst-- > 0) {
        npc.left = again;
        return;
      }
      npc.phase = 'roam';
      npc.left = rest;
      return;
    }
    const d = dist2(g.x, g.y, goal.x, goal.y);
    const a = towards(g, goal);
    g.aim = turnAim(g.aim, a, Math.ceil(turn * game.rate));
    const way = d < near * near ? a + AIM_STEPS / 2 : d > far * far ? a : a + AIM_STEPS / 4;
    go(g, way & (AIM_STEPS - 1), npc.speed * game.rate);
    if (npc.left > 0) return;
    npc.phase = 'aim';
    npc.left = aim;
    npc.burst = Math.min(2, Math.floor(npc.tough / BRAIN.tougher.burst));
    game.events.push({ type: 'charging', x: g.x, y: g.y });
  },

  splitter(game, g) {
    chase(game, g, BRAIN.splitter.turn);
    if (g.npc.left > 0) return;
    g.npc.left = BRAIN.splitter.every;
    fire(game, g, BRAIN.splitter.range);
  },

  thief(game, g) {
    const { turn, grab, loaded } = BRAIN.thief;
    const { npc } = g;
    const { x0, y0, x1, y1 } = game.field;
    const step = Math.ceil(turn * game.rate);
    if (npc.carrying) {
      // Off with it, through the nearest wall.
      const sides = [g.x - x0, x1 - g.x, g.y - y0, y1 - g.y];
      const least = Math.min(...sides);
      const out = [AIM_STEPS / 2, 0, (AIM_STEPS * 3) / 4, AIM_STEPS / 4][sides.indexOf(least)]!;
      g.aim = turnAim(g.aim, out, step);
      go(g, g.aim, npc.speed * loaded * game.rate);
      if (least > g.radius + 2) return;
      g.alive = false;
      game.events.push({ type: 'stolen', x: g.x, y: g.y });
      game.lost(g);
      return;
    }
    const loot = game.loot();
    let goal: { x: number; y: number } | null = loot;
    for (const c of game.cores) {
      if (loot) break;
      if (c.fake !== undefined) continue;
      if (!goal || dist2(g.x, g.y, c.x, c.y) < dist2(g.x, g.y, goal.x, goal.y)) goal = c;
    }
    if (!goal) return chase(game, g, BRAIN.chaser.turn, npc.speed / 2);
    g.aim = turnAim(g.aim, towards(g, goal), step);
    go(g, g.aim, npc.speed * game.rate);
    if (!touching(g.x, g.y, grab, goal.x, goal.y, 0)) return;
    npc.carrying = loot ? 'bullet' : 'core';
    if (!loot) game.cores = game.cores.filter((c) => c !== goal);
    game.events.push({ type: 'grabbed', x: g.x, y: g.y });
  },

  shielder(game, g) {
    const { turn, every, range } = BRAIN.shielder;
    if (g.npc.phase === 'stunned') {
      if (g.npc.left > 0) return;
      g.npc.phase = 'roam';
      g.npc.left = every / 2;
    }
    chase(game, g, turn);
    if (g.npc.left > 0) return;
    g.npc.left = every;
    fire(game, g, range);
  },

  lurker(game, g) {
    const { sight, warn, lunge, speed, rest, drawn } = BRAIN.lurker;
    const { npc } = g;
    const you = game.nearestBody(g.x, g.y);
    switch (npc.phase) {
      case 'aim':
        if (npc.left > 0) return;
        npc.phase = 'lunge';
        npc.left = lunge;
        return;
      case 'lunge':
        go(g, g.aim, speed * game.rate);
        if (npc.left > 0) return;
        npc.phase = 'rest';
        npc.left = rest;
        return;
      case 'rest':
        if (npc.left <= 0) npc.phase = 'roam';
        return;
      default:
        chase(game, g, BRAIN.chaser.turn, npc.speed * (game.player.heat > 0 ? drawn : 1));
        if (dist2(g.x, g.y, you.x, you.y) > sight * sight) return;
        npc.phase = 'aim';
        npc.left = warn;
        g.aim = towards(g, you); // locked now, so a sidestep works
        game.events.push({ type: 'charging', x: g.x, y: g.y });
    }
  },

  hunter(game, g) {
    const { turn, perCore, most } = BRAIN.hunter;
    const { npc } = g;
    if (npc.phase === 'stunned') {
      if (npc.left > 0) return;
      npc.phase = 'roam';
      g.flying = false;
    }
    chase(game, g, turn, Math.min(most, npc.speed + perCore * game.hunted));
  },

  mine() {},
};

/** A mine is the one thing a Hunter minds. */
export function stunHunters(game: Game, x: number, y: number, radius: number): void {
  for (const g of game.ghosts) {
    if (!g.alive || !isNpc(g) || g.npc.kind !== 'hunter' || !touching(x, y, radius, g.x, g.y, g.radius)) continue;
    g.npc.phase = 'stunned';
    g.npc.left = BRAIN.hunter.stun;
    g.flying = true; // harmless for now
    game.events.push({ type: 'stunned', x: g.x, y: g.y });
  }
}

/** True if this enemy's shield takes a hit that flies along this aim. */
export function blocksFront(g: Ghost, aim: number): boolean {
  const from = aim + AIM_STEPS / 2; // the side it comes from
  if (g.gap !== null) return Math.abs(aimOff(g.gap, from)) > TITAN.warden.gap / 2;
  return g.npc !== null && g.npc.shield > 0 && Math.abs(aimOff(g.aim, from)) <= BRAIN.shielder.blocks;
}

/** A shot has landed on that shield. Enough of them and it is gone for good. */
export function wearShield(game: Game, g: Ghost, damage: number): void {
  const { npc, x, y, round } = g;
  if (!npc || npc.shield <= 0) return; // the Warden's never breaks
  npc.shield = Math.max(0, npc.shield - damage);
  if (npc.shield > 0) {
    game.events.push({ type: 'shieldWorn', x, y, round, left: npc.shield / npc.maxShield });
    return;
  }
  npc.phase = 'stunned';
  npc.left = BRAIN.shielder.reels;
  game.events.push({ type: 'shieldBroken', x, y, round });
}

/** What killing it is worth, and what it leaves behind. */
export function enemyKilled(game: Game, g: Ghost): { cores: number; score: number } {
  if (!isNpc(g)) return { cores: GHOST.coreValue, score: SCORE.ghost };
  const { kind, small, carrying } = g.npc;
  game.nextArrival = Math.max(game.nextArrival, pauseOf(game, CROWD.afterKill));
  if (small) return { cores: BRAIN.small.worth, score: SCORE.core };
  if (kind === 'splitter') {
    for (const side of [1, -1]) {
      const half = addEnemy(game, 'chaser', g.x, g.y, true);
      const a = (g.aim + (side * AIM_STEPS) / 4) & (AIM_STEPS - 1);
      half.pushX = cosAim(a) * BRAIN.small.throwOut;
      half.pushY = sinAim(a) * BRAIN.small.throwOut;
    }
  }
  if (carrying) game.lost(g);
  const back = carrying === 'core' ? 1 : 0;
  return { cores: ENEMIES[kind].worth + back, score: SCORE.ghost + back * SCORE.core };
}
