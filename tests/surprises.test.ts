import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARENA, CORE, OPENING, ROUND } from '../src/config/balance';
import { OWNER } from '../src/config/enemies';
import { FAKE_COLOR, SURPRISE, SURPRISES, SURPRISE_IDS, type SurpriseId } from '../src/config/surprises';
import type { TwistId } from '../src/config/twists';
import { hashGame, replayRun } from '../src/replay/runLog';
import { BTN, packCommand } from '../src/sim/command';
import { addEnemy } from '../src/sim/enemies';
import { Game, type Core } from '../src/sim/game';
import type { Surprises } from '../src/sim/surprises';
import { casual, playBot } from './bot';
import { bullet } from './bullet';

const FIRE = packCommand(BTN.fire, 0);
const count = (game: Game, type: string) => game.events.filter((e) => e.type === type).length;
const core = (x: number, y: number): Core => ({ x, y, hp: 99, bornTick: 0, bladeReady: 0 });

/** A Twist round in which this starts at once, and nobody but your ghosts is there. */
function start(kind: SurpriseId, twist: TwistId = 'swap', round = 3): { game: Game; s: Surprises } {
  const game = new Game(5, 'medium', 'twist');
  for (;;) {
    game.twistOffers = [[game.round === round ? twist : game.round === 1 ? 'lava' : 'bounce']];
    game.chooseTwist(0);
    if (game.round === round) break;
    Object.assign(game, { twists: [], crowd: null, arrivals: [], ghosts: [] });
    game.surprises = null;
    Object.assign(game.player, { x: 200, y: 200 * game.round, hearts: 3 });
    while (game.status === 'playing') game.step(FIRE);
    game.player.hearts = 3;
    game.nextRound(game.offers[0] ?? null);
  }
  Object.assign(game, { cores: [], bullets: [] });
  Object.assign(game.player, { x: 900, y: 360, invuln: 0, hearts: 99 });
  const s = game.surprises!;
  s.start(kind);
  return { game, s };
}
const run = (g: Game, ticks: number, cmd = 0) => {
  for (let i = 0; i < ticks && g.status === 'playing'; i++) g.step(cmd);
};

describe('surprises', () => {
  it('turn up only in Twist, from its first round on, and never in a boss fight', () => {
    for (const mode of ['classic', 'endless', 'obsession', 'rush'] as const) expect(new Game(1, 'medium', mode).surprises).toBeNull();
    let [first, most] = [0, 0];
    for (let seed = 1; seed <= 12; seed++) {
      const seen = new Map<number, number>();
      playBot(seed, 2, false, 'medium', 'twist', {}, (g) => {
        g.player.hearts = 3;
        seen.set(g.round, (seen.get(g.round) ?? 0) + count(g, 'surprise'));
        return BTN.left; // with Frozen time, nothing happens while you stand still
      });
      first += seen.get(1)!;
      most = Math.max(most, ...seen.values());
    }
    expect(first).toBeGreaterThan(5);
    expect(most).toBe(1);
  });

  it('come without repeats while there are others, and never with a twist they clash with', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const kinds: SurpriseId[] = [];
      playBot(seed, 9, false, 'medium', 'twist', {}, (g) => {
        g.player.hearts = 3;
        for (const e of g.events) {
          if (e.type !== 'surprise') continue;
          kinds.push(e.kind);
          expect(g.twists.some((t) => SURPRISES[e.kind].clashes.includes(t.id))).toBe(false);
        }
        return 0;
      });
      expect(new Set(kinds.slice(0, 3)).size).toBe(Math.min(3, kinds.length));
    }
    for (const id of SURPRISE_IDS) expect(SURPRISES[id].clashes).toContain('blackout');
  });

  it('replay exactly', { timeout: 30000 }, () => {
    for (const seed of [2, 5, 9]) {
      const { log, hashes } = playBot(seed, 6, true, 'easy', 'twist', {}, casual(seed));
      const replayed: number[] = [];
      replayRun(JSON.parse(JSON.stringify(log)), (g) => replayed.push(hashGame(g)));
      expect(replayed.join() === hashes.join()).toBe(true);
    }
  });

  it('meteors hit whoever stands under them', () => {
    const { game, s } = start('meteors');
    const g = game.ghosts[0]!;
    s.meteors = [{ x: game.player.x, y: game.player.y, left: 1 }, { x: g.x, y: g.y, left: 1 }];
    game.step(0);
    expect(game.lastHurt?.how).toBe('meteor');
    expect(g.alive).toBe(false);
  });

  it('extra cores burst when nobody smashes them', () => {
    const { game } = start('rush');
    expect(game.cores.filter((c) => c.extra)).toHaveLength(SURPRISE.rush.cores);
    let burst = 0;
    game.ghosts = [];
    for (let i = 0; i <= SURPRISE.rush.lasts; i++) {
      game.step(0);
      burst += count(game, 'coreBurst');
    }
    expect(burst).toBe(SURPRISE.rush.cores);
    expect(game.cores).toHaveLength(0);
  });

  it('a bounty pays if you are quick', () => {
    const { game, s } = start('bounty');
    const before = game.progress;
    game.damageGhost(s.marked!, 99);
    expect(game.progress - before).toBe(3 + SURPRISE.bounty.worth);
    const slow = start('bounty');
    slow.s.left = 1;
    slow.game.step(0);
    expect(slow.game.bullets.filter((b) => b.hostile).length).toBeGreaterThanOrEqual(SURPRISE.bounty.bullets);
  });

  it('gravity drags you, cores and bullets one way after a warning, and then back', () => {
    const { game, s } = start('gravity');
    game.ghosts = [];
    Object.assign(game.player, { x: 640, y: 360 });
    game.cores = [core(400, 300)];
    const way = { ...s.gravity! };
    run(game, SURPRISE.gravity.warn - 2);
    expect([game.player.x, game.player.y]).toEqual([640, 360]);
    game.bullets = [bullet({ x: 640, y: 100, hostile: true, ticksLeft: 999 })];
    const { vx, vy } = game.bullets[0]!;
    run(game, 40);
    const b = game.bullets[0]!;
    expect((game.player.x - 640) * way.x + (game.player.y - 360) * way.y).toBeGreaterThan(50);
    expect((game.cores[0]!.x - 400) * way.x + (game.cores[0]!.y - 300) * way.y).toBeGreaterThan(15);
    expect((b.vx - vx) * way.x + (b.vy - vy) * way.y).toBeGreaterThan(1);
    run(game, SURPRISE.gravity.lasts / 2);
    expect([s.gravity!.x + way.x, s.gravity!.y + way.y]).toEqual([0, 0]);
    run(game, SURPRISE.gravity.lasts);
    expect(s.gravity).toBeNull();
  });

  it('you can always fly against gravity', () => {
    expect(SURPRISE.gravity.you).toBeLessThan((310 / 60) * 0.6);
  });

  it('a thunderstorm shows you everything only for moments', () => {
    const { game, s } = start('storm');
    let [seen, flashes] = [0, 0];
    for (let i = 0; i < SURPRISE.storm.lasts - 1; i++) {
      game.step(0);
      if (s.sees(100, 100)) seen++;
      flashes += count(game, 'lightning');
      expect(s.sees(game.player.x + 50, game.player.y)).toBe(true);
    }
    expect(flashes).toBeGreaterThan(3);
    expect(seen / SURPRISE.storm.lasts).toBeLessThan(0.4);
    run(game, 2);
    expect(s.sees(100, 100)).toBe(true);
  });

  it('raging ghosts leave their paths for you, and find their way back without a jump', () => {
    const { game, s } = start('rage');
    game.player.invuln = 9999;
    const g = game.ghosts[0]!;
    const away = () => Math.hypot(g.x - game.player.x, g.y - game.player.y);
    run(game, SURPRISE.rage.warn);
    const from = away();
    let [x, y, longest] = [g.x, g.y, 0];
    const watched = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        game.step(0);
        longest = Math.max(longest, Math.hypot(g.x - x, g.y - y));
        [x, y] = [g.x, g.y];
      }
    };
    watched(120);
    expect(from - away()).toBeGreaterThan(250);
    watched(SURPRISE.rage.lasts);
    expect(s.raging).toBe(false);
    expect([g.x, g.y]).toEqual([g.track!.x[game.tick - 1], g.track!.y[game.tick - 1]]);
    expect(longest).toBeLessThan(12);
  });

  it('rage in other rounds: more of them, and every kind comes at you', () => {
    const { game } = start('rage', 'lasers', 4);
    game.player.invuln = 9999;
    expect(game.arrivals.length + game.ghosts.filter((g) => g.alive).length).toBeGreaterThan(game.crowd!.size);
    const sniper = addEnemy(game, 'sniper', 300, 360);
    run(game, SURPRISE.rage.warn + 60);
    const near = Math.hypot(sniper.x - game.player.x, sniper.y - game.player.y);
    expect(near).toBeLessThan(500);
  });

  it('fake cores sit beside real ones, count for nothing, and burst at any shot', () => {
    const { game, s } = start('fakes');
    game.ghosts = [];
    game.cores = [core(400, 360)];
    s.start('fakes');
    const fake = game.cores.find((c) => c.fake !== undefined)!;
    expect(Math.hypot(fake.x - 400, fake.y - 360)).toBeCloseTo(SURPRISE.fakes.beside);
    for (const hostile of [false, true]) {
      const before = game.progress;
      const trap = { ...fake, fake: Infinity };
      game.cores = [trap];
      game.bullets = [bullet({ x: trap.x - 12, y: trap.y, hostile, owner: hostile ? 1 : 0 })];
      let burst = 0;
      for (let i = 0; i <= SURPRISE.fakes.fuse + 1; i++) {
        game.step(0);
        burst += count(game, 'coreBurst');
      }
      expect([burst, game.progress - before]).toEqual([1, 0]);
      expect(game.bullets.filter((b) => b.owner === OWNER.fake)).toHaveLength(SURPRISE.fakes.bullets);
    }
    run(game, SURPRISE.fakes.lasts);
    expect(game.cores.some((c) => c.fake !== undefined)).toBe(false);
  });

  it('nothing else is the colour of fake cores', () => {
    const hue = (color: number): [number, number] => {
      const [r, g, b] = [color >> 16, (color >> 8) & 255, color & 255];
      const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
      if (most === least || g < most) return [r === most && g > b ? (60 * (g - b)) / (most - least) : 999, (most - least) / (most || 1)];
      return [120 + (60 * (b - r)) / (most - least), (most - least) / most];
    };
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? files(`${dir}/${f.name}`) : /\.(ts|css)$/.test(f.name) ? [`${dir}/${f.name}`] : []);
    const close: string[] = [];
    for (const file of files('src')) {
      for (const [text, hex] of readFileSync(file, 'utf8').matchAll(/(?:0x|#)([0-9a-f]{6})\b/gi)) {
        const color = parseInt(hex!, 16);
        const [h, strength] = hue(color);
        if (color !== FAKE_COLOR && strength > 0.25 && h > 62 && h < 125) close.push(`${file} ${text}`);
      }
    }
    expect(close).toEqual([]);
  });
});

describe('the first rounds of Classic', () => {
  it('are shorter, on every difficulty, and only there', () => {
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const g = new Game(3, d);
      const ticks: number[] = [];
      while (g.round < 5) {
        if (!g.boss) ticks.push(g.roundTicks);
        g.player.hearts = 9;
        while (g.status === 'playing') g.step(0);
        g.nextRound(null);
      }
      expect(ticks).toEqual([...OPENING.ticks, ROUND.ticks, ROUND.ticks]);
    }
    expect(start('meteors').game.roundTicks).toBe(ROUND.ticks);
  });

  it('have fewer cores, and a wait before the next', () => {
    const g = new Game(3);
    expect(g.cores).toHaveLength(OPENING.onScreen);
    g.damageCore(g.cores[0]!, 99);
    run(g, OPENING.wait - 1);
    expect(g.cores).toHaveLength(OPENING.onScreen - 1);
    run(g, 2);
    expect(g.cores).toHaveLength(OPENING.onScreen);
    while (g.round < 6) {
      while (g.status === 'playing') {
        g.player.hearts = 9;
        g.step(0);
      }
      g.nextRound(null, g.mustErase ? 1 : null);
    }
    expect(g.cores).toHaveLength(CORE.onScreen);
  });

  it('leave ghosts that keep flying and shooting to the end of a longer round', () => {
    const g = new Game(3);
    g.player.hearts = 9;
    let i = 0;
    while (g.status === 'playing') g.step(packCommand((i++ % 120 < 60 ? BTN.right : BTN.down) | BTN.fire, i * 3));
    const [t] = g.tracks;
    const end = OPENING.ticks[0];
    let shots = 0;
    for (let k = end; k < ROUND.ticks; k++) {
      expect(Math.hypot(t!.x[k]! - t!.x[k - 1]!, t!.y[k]! - t!.y[k - 1]!)).toBeLessThan(20);
      if (t!.flags[k]! & 1) shots++;
    }
    expect(shots).toBeGreaterThan(20);
    expect([t!.x[end], t!.y[end]]).toEqual([t!.x[end - 1], t!.y[end - 1]]);
    expect(t!.x[ROUND.ticks - 1]! + t!.y[ROUND.ticks - 1]!).toBeLessThan(ARENA.w + ARENA.h);
  });
});
