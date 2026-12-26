import { PLAYER } from '../src/config/balance';
import type { DifficultyId } from '../src/config/difficulty';
import type { ModeId } from '../src/config/modes';
import { createRunLog, hashGame, recordCommand, recordRound, recordTwist, type RunLog } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { Game, type Loadout } from '../src/sim/game';
import { MOVES, botCommand, hazard } from '../src/ui/pilot';

export { botCommand };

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
