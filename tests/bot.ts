import { ARENA, BULLET, PLAYER, ROUND, ULTIMATE, UPGRADE } from '../src/config/balance';
import type { DifficultyId } from '../src/config/difficulty';
import { createRunLog, hashGame, recordCommand, recordRound, type RunLog } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';

const MOVES = [
  [0, 0, 0], [1, 0, BTN.right], [-1, 0, BTN.left], [0, 1, BTN.down], [0, -1, BTN.up],
  [0.707, 0.707, BTN.right | BTN.down], [-0.707, 0.707, BTN.left | BTN.down],
  [0.707, -0.707, BTN.right | BTN.up], [-0.707, -0.707, BTN.left | BTN.up],
] as const;

/** Perfect aim and a short look ahead: steers clear of danger while closing in on targets. */
export function botCommand(game: Game): number {
  const p = game.player;
  const dist = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  const enemies = game.ghosts.filter((g) => g.alive);
  const targets = [...game.cores, ...enemies.filter((g) => !g.shielded && !g.dashing)];
  const target = targets.reduce((a, b) => (dist(b) < dist(a) ? b : a), targets[0] ?? { x: 640, y: 360 });

  const danger = (x: number, y: number, t: number): number => {
    let cost = 0;
    const near = (ox: number, oy: number, safe: number, weight: number) => {
      const d = Math.hypot(ox - x, oy - y);
      if (d < safe) cost += weight * (1.2 - d / safe);
    };
    for (const b of game.bullets) {
      if (b.hostile && b.ticksLeft > t) near(b.x + b.vx * t, b.y + b.vy * t, 29 + b.radius, 10);
    }
    for (const g of enemies) {
      const at = Math.min(ROUND.ticks - 1, Math.floor(game.ghostTime + t));
      const pos = g.role === 'ghost' ? { x: g.track!.x[at]!, y: g.track!.y[at]! } : g;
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
    let cost = 0;
    for (const t of [3, 7, 12, 18, 25]) {
      const x = Math.min(ARENA.w - 14, Math.max(14, p.x + move[0] * PLAYER.speed * t));
      const y = Math.min(ARENA.h - 14, Math.max(14, p.y + move[1] * PLAYER.speed * t));
      cost += danger(x, y, t) * (30 / (t + 8));
      if (t === 25) cost += Math.abs(Math.hypot(target.x - x, target.y - y) - 210) / 90;
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = move;
    }
  }

  let buttons: number = best[2];
  if (bestCost > 22 && p.invuln === 0) buttons |= BTN.dash;
  if (dist(target) < BULLET.range) buttons |= BTN.fire;
  if (enemies.some((g) => !g.shielded && dist(g) < ULTIMATE.radius)) buttons |= BTN.ultimate;
  const aim = Math.round((Math.atan2(target.y - p.y, target.x - p.x) / (Math.PI * 2)) * 1024);
  return packCommand(buttons, aim);
}

export interface BotRun {
  game: Game;
  log: RunLog;
  hashes: number[];
  /** One line per round, for balancing. */
  notes: string[];
}

/** Plays a whole run and banks after bankAfter, if it lives that long. */
export function playBot(seed: number, bankAfter = 12, hash = true, difficulty: DifficultyId = 'medium'): BotRun {
  const run: BotRun = { game: new Game(seed, difficulty), log: createRunLog(seed, difficulty), hashes: [], notes: [] };
  const { game, log } = run;
  for (;;) {
    while (game.status === 'playing') {
      const cmd = botCommand(game);
      recordCommand(log, cmd);
      game.step(cmd);
      if (hash) run.hashes.push(hashGame(game));
    }
    const result = game.boss
      ? `${game.boss.defeated ? 'beat' : 'missed'} in ${Math.round(game.tick / 60)}s`
      : `${game.progress}/${game.quota}`;
    run.notes.push(`r${game.round} ${result} h${game.player.hearts} c${game.charge}`);
    if (game.status !== 'roundOver') return run;
    if (game.round >= bankAfter) {
      game.bank();
      log.banked = true;
      return run;
    }
    const pick = game.offers[seed % 3] ?? game.offers[0] ?? null;
    const erase = game.mustErase ? game.tracks[seed % game.tracks.length]!.round : null;
    game.nextRound(pick, erase);
    recordRound(log, pick, erase);
  }
}
