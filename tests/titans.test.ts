import { describe, expect, it } from 'vitest';
import { TITAN, TITAN_IDS, type TitanId } from '../src/config/bosses';
import { BULLET } from '../src/config/balance';
import { hashGame, replayRun } from '../src/replay/runLog';
import { Colossus, Hive, Overseer, Serpent, Warden, type Titan } from '../src/sim/bosses';
import { Game, type Ghost } from '../src/sim/game';
import { playBot } from './bot';
import { bullet } from './bullet';

/** The fourth upgrade of an Endless run, straight into the fight with this one. */
function fight<T extends Titan>(id: TitanId, _kind: new (g: Game) => T): { g: Game; titan: T } {
  for (let seed = 1; seed < 200; seed++) {
    const g = new Game(seed, 'medium', 'endless');
    if (g.titanOf(5) !== id) continue;
    while (g.round < 5) {
      g.progress = 999;
      g.player.invuln = 99;
      g.step(0);
      g.nextRound(g.offers[0] ?? null);
    }
    g.player.upgrades = [];
    g.player.invuln = 1e6;
    return { g, titan: g.boss!.titan as T };
  }
  throw new Error(`No seed brings ${id}`);
}

const hit = (g: Game, target: Ghost, damage: number) => {
  g.bullets.push(bullet({ x: target.x, y: target.y, vx: 0.01, vy: 0, damage }));
  g.step(0);
};
/** From the right side of it, flying left. */
const shootFrom = (g: Game, target: Ghost, side: number) => {
  g.bullets.push(bullet({
    x: target.x + side * (target.radius + 14), y: target.y, vx: -side * BULLET.speed, vy: 0, damage: 5, aim: side > 0 ? 512 : 0,
  }));
  for (let i = 0; i < 4; i++) g.step(0);
};

describe('bosses of their own kind', () => {
  it('come to round 10 of Twist and to every other boss of Endless, each once before one is back', () => {
    const g = new Game(6, 'medium', 'endless');
    const seen = [5, 15, 25, 35, 45].map((r) => g.titanOf(r));
    expect(new Set(seen)).toEqual(new Set(TITAN_IDS));
    expect([10, 20, 7].map((r) => g.titanOf(r))).toEqual([null, null, null]);
    expect(new Game(6, 'medium', 'twist').titanOf(10)).not.toBeNull();
    for (const mode of ['classic', 'obsession'] as const) {
      expect(new Game(6, 'medium', mode, mode === 'obsession' ? { twist: 'lava' } : {}).titanOf(10)).toBeNull();
    }
  });

  it('can be beaten, and the run then replays exactly', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { game, log } = playBot(seed, 6, true, 'easy', 'endless');
      expect(hashGame(replayRun(log)), String(seed)).toBe(hashGame(game));
    }
  });

  it('the Colossus breaks into two, four and eight', () => {
    const { g, titan } = fight('colossus', Colossus);
    let broken = 0;
    while (!g.boss!.defeated && broken < 40) {
      hit(g, titan.pieces[0]!, 9999);
      broken++;
    }
    expect(broken).toBe(15);
    expect(g.stats.bosses).toBe(1);
  });

  it('the Overseer leaves a gap you fit through', () => {
    const { g, titan } = fight('overseer', Overseer);
    const eye = titan.pieces[0]!;
    while (titan.lines.length === 0) g.step(0);
    expect(titan.lines.length).toBeGreaterThan(5);
    for (const l of titan.lines) expect([l.x, l.y]).toEqual([eye.x, eye.y]);
    const around = titan.lines.map((l) => l.aim).sort((a, b) => a - b);
    for (let i = 1; i < around.length; i++) expect(around[i]! - around[i - 1]!).toBeGreaterThan(40);
  });

  it('the Hive grows its cells back, and dies with its core', () => {
    const { g, titan } = fight('hive', Hive);
    hit(g, titan.cells[2]!, 9999);
    expect(titan.cells[2]).toBeNull();
    for (let i = 0; i < TITAN.hive.regrow + 2; i++) g.step(0);
    expect(titan.cells[2]).not.toBeNull();
    hit(g, titan.core, 9999);
    expect(g.boss!.defeated).toBe(true);
    expect(g.ghosts.some((o) => o.alive)).toBe(false);
  });

  it('the Serpent can only be hurt at its tail', () => {
    const { g, titan } = fight('serpent', Serpent);
    const long = titan.body.length;
    hit(g, titan.head, 50);
    hit(g, titan.body[0]!, 50);
    expect([titan.head.hp, titan.body.length]).toEqual([titan.head.maxHp, long]);
    while (titan.body.length) hit(g, titan.body.at(-1)!, 9999);
    hit(g, titan.head, 9999);
    expect(g.boss!.defeated).toBe(true);
  });

  it('the Warden can only be hurt through the gap', () => {
    const { g, titan } = fight('warden', Warden);
    const { body } = titan;
    titan.slamIn = 40; // it holds still for this long
    g.step(0);
    body.gap = 512;
    const right = body.hp;
    shootFrom(g, body, 1);
    expect(body.hp).toBe(right);
  });
});
