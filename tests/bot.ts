import { ARENA, BULLET, PLAYER, ROUND, ULTIMATE, UPGRADE } from '../src/config/balance';
import type { DifficultyId } from '../src/config/difficulty';
import type { ModeId } from '../src/config/modes';
import { createRunLog, hashGame, recordCommand, recordRound, recordTwist, type RunLog } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { Bumpers, Clockwork, Embers, Grinder } from '../src/sim/arenas';
import { Overseer, Serpent, Warden } from '../src/sim/bosses';
import { blocksFront } from '../src/sim/enemies';
import { Game, type Core, type Loadout } from '../src/sim/game';
import { aimAlong } from '../src/sim/math';
import type { Twist } from '../src/sim/twist';
import { BlackHole, Lasers, Lava, Shrink, gapAim } from '../src/sim/twistsArena';
import { OneBullet } from '../src/sim/twistsRules';

const MOVES = [
  [0, 0, 0], [1, 0, BTN.right], [-1, 0, BTN.left], [0, 1, BTN.down], [0, -1, BTN.up],
  [0.707, 0.707, BTN.right | BTN.down], [-0.707, 0.707, BTN.left | BTN.down],
  [0.707, -0.707, BTN.right | BTN.up], [-0.707, -0.707, BTN.left | BTN.up],
] as const;

/** Danger from the arena itself, at a spot in so many ticks: what anybody sees coming. */
function hazard(game: Game, x: number, y: number, t: number): number {
  const twist = <T extends Twist>(kind: new (g: Game) => T): T | undefined =>
    game.twists.find((o): o is T => o instanceof kind);
  const [lava, lasers, shrink, hole] = [twist(Lava), twist(Lasers), twist(Shrink), twist(BlackHole)];
  const { arena } = game;
  const titan = game.boss?.titan;
  let cost = 0;
  const near = (ox: number, oy: number, safe: number, weight: number) => {
    const d = Math.hypot(ox - x, oy - y);
    if (d < safe) cost += weight * (1.2 - d / safe);
  };
  if (lava?.burns(x, y)) cost += 8;
  else if (lava?.burns(x, y, t + 12)) cost += 5;
  if (shrink) {
    const { x0, y0, x1, y1 } = game.field;
    if (Math.min(x - x0, x1 - x, y - y0, y1 - y) < 30) cost += 12;
  }
  if (hole) {
    const d = Math.hypot(x - hole.x, y - hole.y);
    if (d < hole.ring + 25) cost += 14 * (1.4 - d / (hole.ring + 25));
  }
  for (const b of lasers?.beams ?? []) {
    const [across, along] = b.upright ? [x, y] : [y, x];
    const at = b.at + b.way * Math.max(0, t - b.warn) * 4;
    if (Math.abs(across - at) < 34 && Math.abs(along - b.gap) > 60) cost += 9;
  }
  for (const m of game.surprises?.meteors ?? []) if (Math.abs(m.left - t) < 14 || t === 25) near(m.x, m.y, 100, 10);
  if (game.surprises?.kind === 'rush' && game.surprises.left - t < 20) {
    for (const c of game.cores) if (c.extra) near(c.x, c.y, 90, 6);
  }
  const { marked } = game.surprises ?? {};
  if (marked?.alive && game.surprises!.left - t < 20) near(marked.x, marked.y, 130, 6);
  if (arena instanceof Clockwork) {
    for (const h of arena.hands) {
      const a = ((h.at + h.turn * arena.way * arena.pace * t) / 1024) * Math.PI * 2;
      const [rx, ry] = [x - arena.x, y - arena.y];
      const along = rx * Math.cos(a) + ry * Math.sin(a);
      const off = Math.abs(ry * Math.cos(a) - rx * Math.sin(a));
      if (along > -20 && along < h.length + 20 && off < 34) cost += 9 * (1.3 - off / 34);
    }
  }
  if (arena instanceof Bumpers) {
    for (const b of arena.bumpers) near(b.x, b.y, b.radius + (b.fuse > 0 ? 150 : 24), b.fuse > 0 ? 9 : 4);
  }
  if (arena instanceof Embers) {
    for (const e of arena.embers) if (e.left && e.age + t >= 36 && e.age + t < arena.life && Math.hypot(x - e.x, y - e.y) < 24) cost += 7;
  }
  if (arena instanceof Grinder && (x < 70 || x > ARENA.w - 70)) cost += 10;
  const onLine = (lx: number, ly: number, aim: number, wide: number, weight: number) => {
    const a = (aim / 1024) * Math.PI * 2;
    const [rx, ry] = [x - lx, y - ly];
    const off = Math.abs(ry * Math.cos(a) - rx * Math.sin(a));
    if (rx * Math.cos(a) + ry * Math.sin(a) > 0 && off < wide) cost += weight * (1.3 - off / wide);
  };
  if (titan instanceof Overseer) for (const l of titan.lines) if (l.left < 45) onLine(l.x, l.y, l.aim, 26, 8);
  if (titan instanceof Serpent && titan.aiming) onLine(titan.head.x, titan.head.y, titan.head.aim, 50, 10);
  if (titan instanceof Warden && titan.glow > 0) {
    const side = aimAlong(x - titan.body.x, y - titan.body.y);
    if (Math.abs(((side - titan.body.gap! + 1536) & 1023) - 512) > 100) cost += 5;
  }
  if (game.twists.some((o) => o.id === 'noGuns')) {
    for (const c of game.cores) if (Math.hypot(x - c.x, y - c.y) < 55) cost += 9;
  }
  return cost;
}

/** Perfect aim and a short look ahead: steers clear of danger while closing in on targets. */
export function botCommand(game: Game): number {
  const p = game.player;
  const dist = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  const enemies = game.ghosts.filter((g) => g.alive && g.ally === 0);
  const twist = <T extends Twist>(kind: new (g: Game) => T): T | undefined =>
    game.twists.find((t): t is T => t instanceof kind);
  const [one, lasers] = [twist(OneBullet), twist(Lasers)];
  const dashes = game.twists.some((t) => t.id === 'noGuns');
  const loose = one?.loose && !one.loose.taken ? [one.loose] : null;
  const self = game.laws.reversed ? enemies.filter((g) => dist(g) < 600) : [];
  const targets = loose ?? (self.length ? self : null) ?? [
    ...game.cores.filter((c) => c.team !== 1 && game.sees(c.x, c.y)),
    ...enemies.filter((g) => !g.shielded && !g.dashing && !blocksFront(g, aimAlong(g.x - p.x, g.y - p.y))),
  ];
  /** How close it wants to be. */
  const reach = Math.min(BULLET.range * game.model.range, p.build.range);
  const ideal = loose ? 0 : dashes ? 95 : Math.min(210, reach * 0.55);
  const target = targets.reduce((a, b) => (dist(b) < dist(a) ? b : a), targets[0] ?? { x: 640, y: 360 });
  // Worth a detour, but not a trip across the arena.
  const { lying } = game.drops;
  const goal = !loose && lying && dist(lying) < 380 ? { x: lying.x, y: lying.y, ideal: 0 } : { x: target.x, y: target.y, ideal };

  const danger = (x: number, y: number, t: number): number => {
    let cost = 0;
    const near = (ox: number, oy: number, safe: number, weight: number) => {
      const d = Math.hypot(ox - x, oy - y);
      if (d < safe) cost += weight * (1.2 - d / safe);
    };
    cost += hazard(game, x, y, t);
    for (const b of game.bullets) {
      if ((b.hostile || b.wild) && b.ticksLeft > t) near(b.x + b.vx * t, b.y + b.vy * t, 29 + b.radius, 10);
    }
    for (const g of enemies) {
      const at = Math.min(ROUND.ticks - 1, Math.floor(game.ghostTime + t));
      const pos = g.role === 'ghost' && !game.laws.backwards ? { x: g.track!.x[at]!, y: g.track!.y[at]! } : { x: g.x + g.vx * t, y: g.y + g.vy * t };
      if (g.npc?.kind === 'sniper' && g.npc.phase === 'aim') {
        const a = (g.aim / 1024) * Math.PI * 2;
        const [rx, ry] = [x - g.x, y - g.y];
        if (rx * Math.cos(a) + ry * Math.sin(a) > 0 && Math.abs(ry * Math.cos(a) - rx * Math.sin(a)) < 32) cost += 7;
      }
      if (!g.flying) near(pos.x, pos.y, g.radius + (g.build.blades > 0 ? 105 : 45), 10);
    }
    const { boss } = game;
    if (boss && !boss.shadow && boss.move === 'charge' && boss.stunnedAt < 0) {
      // Stay off the line it is about to ram along.
      const a = (boss.chargeAim / 1024) * Math.PI * 2;
      const [rx, ry] = [x - boss.heart.x, y - boss.heart.y];
      const along = rx * Math.cos(a) + ry * Math.sin(a);
      const off = Math.abs(ry * Math.cos(a) - rx * Math.sin(a));
      const reach = boss.exposedAt < 0 ? 130 : 65;
      if (along > -reach && off < reach) cost += 12 * (1.3 - off / reach);
    }
    for (const b of game.bombs) {
      if (b.owner === 0) continue;
      const radius = b.kind === 'mine' && b.fuse === null ? UPGRADE.mines.trigger : b.radius || 90;
      near(b.x, b.y, radius + 20, 6);
    }
    for (const b of game.beams) {
      const a = (b.aim / 1024) * Math.PI * 2;
      const [rx, ry] = [x - b.x, y - b.y];
      const off = Math.abs(ry * Math.cos(a) - rx * Math.sin(a));
      if (rx * Math.cos(a) + ry * Math.sin(a) > 0 && off < 40) cost += 10 * (1.2 - off / 40);
    }
    return cost;
  };

  let best: (typeof MOVES)[number] = MOVES[0];
  let bestCost = Infinity;
  for (const move of MOVES) {
    if (move === MOVES[0] && game.twists.some((t) => t.id === 'frozen')) continue;
    let cost = 0;
    for (const t of [3, 7, 12, 18, 25]) {
      const x = Math.min(ARENA.w - 14, Math.max(14, p.x + move[0] * PLAYER.speed * game.model.speed * t));
      const y = Math.min(ARENA.h - 14, Math.max(14, p.y + move[1] * PLAYER.speed * game.model.speed * t));
      cost += danger(x, y, t) * (30 / (t + 8));
      if (game.twin) cost += danger(ARENA.w - x, y, t) * (30 / (t + 8));
      if (t === 25) cost += Math.abs(Math.hypot(goal.x - x, goal.y - y) - goal.ideal) / (loose ? 25 : 90);
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = move;
    }
  }

  let buttons: number = best[2];
  if (bestCost > 22 && p.invuln === 0) buttons |= BTN.dash;
  // Nobody can run from a beam for long: go through it.
  for (const b of lasers?.beams ?? []) {
    const [across, along] = b.upright ? [p.x, p.y] : [p.y, p.x];
    const ahead = (across - b.at) * b.way;
    if (b.warn > 4 || ahead < 0 || ahead > 60 || Math.abs(along - b.gap) < 80 || p.dashCooldown > 1) continue;
    buttons = BTN.dash | (b.upright ? (b.way > 0 ? BTN.left : BTN.right) : b.way > 0 ? BTN.up : BTN.down);
  }
  if (dist(target) < reach) buttons |= BTN.fire;
  if (enemies.some((g) => !g.shielded && dist(g) < ULTIMATE.radius)) buttons |= BTN.ultimate;
  if (dashes) {
    const core = game.cores.includes(target as Core) ? (target as Core) : null;
    const side = aimAlong(p.x - target.x, p.y - target.y);
    const open = !core || Math.abs(((side - gapAim(core, game.tick + 6) + 1536) & 1023) - 512) < 130;
    if (dist(target) > 140 || !open) buttons &= ~BTN.fire;
  }
  const aim = Math.round((Math.atan2(target.y - p.y, target.x - p.x) / (Math.PI * 2)) * 1024);
  return packCommand(buttons, aim);
}

/** Catches whatever comes close and throws it at the nearest enemy. */
export const grabby = (play: (game: Game) => number = botCommand) => (game: Game): number => {
  const cmd = play(game);
  const p = game.player;
  if (game.hands.holding) {
    const foes = game.ghosts.filter((g) => game.canHurt(g));
    const near = foes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (!near) return cmd | BTN.grab;
    const aim = Math.round((Math.atan2(near.y - p.y, near.x - p.x) / (Math.PI * 2)) * 1024) & 1023;
    // Once to aim, once to let go.
    return (cmd & ~(1023 << 6)) | (aim << 6) | (game.tick % 2 ? BTN.grab : 0);
  }
  const close = game.bullets.some((b) => b.hostile && !b.blade && Math.hypot(b.x - p.x, b.y - p.y) < 62);
  return close && game.hands.rest <= 0 ? cmd | BTN.grab : cmd;
};

/**
 * Someone more like a person, for balancing: they react late to bullets, keep going the same way for a
 * while, and aim loosely. What the arena does they do see coming.
 */
export function casual(seed: number, holds = 22, miss = 55): (game: Game) => number {
  let r = seed * 77 + 1;
  const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
  let [held, until, off, tick] = [0, 0, 0, 0];
  const arrows = BTN.up | BTN.down | BTN.left | BTN.right;
  return (game) => {
    const wants = botCommand(game);
    const p = game.player;
    const move = MOVES.find((m) => m[2] === (held & arrows)) ?? MOVES[0];
    const ahead = hazard(game, p.x + move[0] * PLAYER.speed * 9, p.y + move[1] * PLAYER.speed * 9, 9);
    if (tick++ >= until || (ahead > 4 && tick > until - holds)) {
      held = wants & (arrows | BTN.dash);
      until = tick + holds * (0.5 + next());
      off = Math.round((next() - 0.5) * 2 * miss);
    } else held &= arrows;
    return packCommand(held | (wants & (BTN.fire | BTN.ultimate)), ((wants >> 6) & 1023) + off);
  };
}

export interface BotRun {
  game: Game;
  log: RunLog;
  hashes: number[];
  /** One line per round, for balancing. */
  notes: string[];
}

/** Plays a whole run and banks after bankAfter, if it lives that long. */
export function playBot(
  seed: number, bankAfter = 12, hash = true, difficulty: DifficultyId = 'medium', mode: ModeId = 'classic',
  loadout: Partial<Loadout> = {}, play: (game: Game) => number = botCommand,
): BotRun {
  const run: BotRun = {
    game: new Game(seed, difficulty, mode, loadout), log: createRunLog(seed, difficulty, mode, loadout), hashes: [], notes: [],
  };
  const { game, log } = run;
  for (;;) {
    if (game.status === 'choosing') {
      const choice = seed % game.twistOffers.length;
      game.chooseTwist(choice);
      recordTwist(log, choice);
    }
    while (game.status === 'playing') {
      const cmd = play(game);
      recordCommand(log, cmd);
      game.step(cmd);
      if (hash) run.hashes.push(hashGame(game));
    }
    const result = game.boss
      ? `${game.boss.defeated ? 'beat' : 'missed'} in ${Math.round(game.tick / 60)}s`
      : `${game.progress}/${game.quota}`;
    const twists = game.twists.map((t) => t.id).join('+');
    run.notes.push(`r${game.round} ${twists} ${result} h${game.player.hearts} c${game.charge} s${game.streak} ${Math.round(game.tick / 60)}s ${game.score}`);
    if (game.status !== 'roundOver') return run;
    if (game.round >= bankAfter) {
      game.bank();
      log.banked = true;
      return run;
    }
    const pick = game.offers[seed % game.offers.length] ?? game.offers[0] ?? null;
    const erase = game.mustErase ? game.tracks[seed % game.tracks.length]!.round : null;
    game.nextRound(pick, erase);
    recordRound(log, pick, erase);
  }
}
