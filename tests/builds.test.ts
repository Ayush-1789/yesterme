import { describe, expect, it } from 'vitest';
import { ARENA, BULLET, COMBO, PLAYER, SWAP, UPGRADE } from '../src/config/balance';
import {
  COMBOS, MAX_LEVEL, UPGRADES, comboHints, combosOf, levelOf, type UpgradeId,
} from '../src/config/upgrades';
import { hashGame } from '../src/replay/runLog';
import { buildOf } from '../src/sim/build';
import { BTN, packCommand } from '../src/sim/command';
import { Game, type Ghost } from '../src/sim/game';
import { bullet } from './bullet';

const FIRE = packCommand(BTN.fire, 0);
const DASH = packCommand(BTN.dash | BTN.right, 0);

const restart = (game: Game) => (game as unknown as { beginRound(): void }).beginRound();

/** Round 1 with these picks and an empty arena. */
const start = (picks: UpgradeId[], seed = 5): Game => {
  const game = new Game(seed);
  game.player.upgrades = [...picks];
  restart(game);
  game.cores = [];
  return game;
};

/** Round 2 as a plain ship, against a ghost that had these picks and repeated this command. */
const versus = (picks: UpgradeId[], cmd: number): { game: Game; ghost: Ghost } => {
  const game = start(picks);
  while (game.status === 'playing') {
    game.player.hearts = 99;
    game.step(cmd);
  }
  game.offers = [];
  game.player.upgrades = [];
  game.nextRound();
  game.cores = [];
  game.player.hearts = 99;
  return { game, ghost: game.ghosts[0]! };
};

const core = (x: number, y: number, hp = 99) => ({ x, y, hp, bornTick: 0, bladeReady: 0 });
const kill = (game: Game, g: Ghost) => {
  for (let i = 0; g.alive && i < 200; i++) {
    game.bullets.push(bullet({ x: g.x, y: g.y, damage: 999 }));
    game.step(0);
  }
};
const count = (game: Game, type: string) => game.events.filter((e) => e.type === type).length;

describe('the upgrade list', () => {
  it('has a text for every level and points only at other upgrades', () => {
    expect(UPGRADES).toHaveLength(14);
    for (const u of UPGRADES) {
      expect(u.help.every(Boolean), u.id).toBe(true);
      const { stronger, weaker } = u.origin;
      const all = [...stronger, ...weaker];
      expect(new Set(all).size, u.id).toBe(all.length);
      expect(all, u.id).not.toContain(u.id);
    }
  });

  it('hints at combos: one pick away, then unlocked', () => {
    expect(comboHints(['longshot'], 'glass').near.map((n) => [n.combo.id, n.missing])).toContainEqual(['railgun', 'piercer']);
    expect(comboHints(['longshot', 'piercer'], 'glass').unlocks.map((c) => c.id)).toEqual(['railgun']);
    expect(comboHints(['ricochet', 'split'], 'split')).toEqual({ unlocks: [], near: [] });
    expect(combosOf(UPGRADES.map((u) => u.id))).toHaveLength(COMBOS.length);
  });
});

describe('levels and origins', () => {
  it('every level changes the ship, whatever the upgrade', () => {
    for (const { id } of UPGRADES) {
      const seen = [0, 1, 2, 3].map((n) => {
        const { picks, ...rest } = buildOf(Array<UpgradeId>(n).fill(id));
        return JSON.stringify({ ...rest, combos: [] }) + (picks.length > 9);
      });
      expect(new Set(seen).size, id).toBe(4);
    }
  });

  it('an origin changes everything it says it does, and in the right direction', () => {
    const numbers = (picks: UpgradeId[]) => {
      const { picks: _, combos: __, ...rest } = buildOf(picks);
      return JSON.stringify(rest);
    };
    for (const u of UPGRADES) {
      for (const other of [...u.origin.stronger, ...u.origin.weaker]) {
        // The same two upgrades, with only the origin differing.
        const neutral = UPGRADES.find((o) =>
          o.id !== u.id && o.id !== other && ![...o.origin.stronger, ...o.origin.weaker].some((i) => i === other || i === u.id)
          && !o.origin.reshapes)!.id;
        expect(numbers([u.id, other, neutral]), `${u.id} on ${other}`).not.toBe(numbers([neutral, u.id, other]));
      }
    }
    expect(buildOf(['ricochet', 'split']).damage).toBeCloseTo(1.25);
    expect(buildOf(['piercer', 'split']).damage).toBeCloseTo(0.75);
    expect(buildOf(['longshot', 'split']).spread).toBe(UPGRADE.split.beamSpread);
  });

  it('offers a level and something new once you own anything, and nothing past level 3', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const picks: UpgradeId[] = ['split', 'mines', 'mines', 'mines'];
      const game = start(picks, seed);
      game.tick = game.roundTicks - 1;
      game.progress = 99;
      game.step(0);
      expect(new Set(game.offers).size).toBe(UPGRADE.offers);
      expect(game.offers).toContain('split');
      expect(game.offers.some((id) => !picks.includes(id))).toBe(true);
      expect(game.offers.some((id) => levelOf(picks, id) >= MAX_LEVEL)).toBe(false);
    }
  });

  it('glass cannon costs a heart only the first time', () => {
    const game = start(['glass']);
    game.tick = game.roundTicks - 1;
    game.progress = 99;
    game.step(0);
    const { hearts } = game.player;
    game.offers = ['glass'];
    game.nextRound('glass');
    expect(game.player.hearts).toBe(hearts);
  });
});

describe('level 2 and 3 effects', () => {
  it('rapid fire speeds up the longer you fire', () => {
    const game = start(['rapid', 'rapid', 'rapid']);
    const shots = (ticks: number) => {
      let n = 0;
      for (let i = 0; i < ticks; i++) {
        game.step(FIRE);
        n += count(game, 'shot');
      }
      return n;
    };
    const cold = shots(60);
    shots(60);
    expect(shots(60)).toBeGreaterThan(cold);
  });

  it('seeker sends the bullet on to a new target after a kill', () => {
    const hits = (picks: UpgradeId[]) => {
      const game = start(picks);
      const { x, y } = game.player;
      const second = core(x + 100, y + 110);
      game.cores = [core(x + 100, y, 1), second];
      (game as unknown as { spawnCore(): void }).spawnCore = () => undefined;
      game.step(FIRE);
      for (let i = 0; i < 60; i++) game.step(0);
      return second.hp < 99;
    };
    expect(hits(['seeker', 'seeker'])).toBe(false);
    expect(hits(['seeker', 'seeker', 'seeker'])).toBe(true);
  });

  it('heavy shot kicks you back, throws off your aim, and at level 3 knocks ghosts off their path', () => {
    const game = start(['heavy']);
    const { x } = game.player;
    const aims = new Set<number>();
    for (let i = 0; i < 40; i++) {
      game.step(FIRE);
      aims.add(game.player.aim);
    }
    expect(game.player.x).toBeLessThan(x - 20);
    expect(aims.size).toBeGreaterThan(3);
    expect(game.bullets[0]!.radius).toBeGreaterThan(BULLET.radius);

    const { game: other, ghost } = versus([], 0);
    const from = ghost.x;
    other.bullets.push(bullet({ x: ghost.x, y: ghost.y, build: buildOf(['heavy', 'heavy', 'heavy']) }));
    for (let i = 0; i < 6; i++) other.step(0);
    expect(ghost.x).toBeGreaterThan(from + 10);
    for (let i = 0; i < 200; i++) other.step(0);
    expect(ghost.x).toBeCloseTo(from, 0);
  });

  it('shield pushes ghosts away at level 2 and comes back once at level 3', () => {
    const { game, ghost } = versus([], 0);
    const p = game.player;
    p.upgrades = ['shield', 'shield', 'shield'];
    p.build = buildOf(p.upgrades);
    [p.guard, p.recharges] = [true, 1];
    const hurt = () => {
      p.invuln = 0;
      game.bullets.push(bullet({ x: p.x, y: p.y, hostile: true }));
      game.step(0);
    };
    [p.x, p.y] = [ghost.x + 80, ghost.y];
    hurt();
    for (let i = 0; i < 6; i++) game.step(0);
    expect(Math.abs(ghost.offX)).toBeGreaterThan(30);
    [p.x, p.y] = [ghost.x + 500, ghost.y];
    for (let i = 0; i < UPGRADE.shield.rechargeTicks; i++) game.step(0);
    expect(p.guard).toBe(true);
    hurt();
    for (let i = 0; i < UPGRADE.shield.rechargeTicks + 5; i++) game.step(0);
    expect(p.guard).toBe(false);
  });

  it('bullet time slows you too, until level 3', () => {
    const speed = (level: number) => {
      const game = start(Array<UpgradeId>(level).fill('bulletTime'));
      game.slowTicks = 30;
      const { x } = game.player;
      game.step(packCommand(BTN.right, 0));
      return game.player.x - x;
    };
    expect(speed(1)).toBeCloseTo(PLAYER.speed * UPGRADE.bulletTime.ownSpeed[0]);
    expect(speed(3)).toBeCloseTo(PLAYER.speed);
  });

  it('kills refill the dash with blast dash 3 and speed you up with glass cannon 3', () => {
    const { game, ghost } = versus([], 0);
    game.player.upgrades = ['blast', 'blast', 'blast', 'glass', 'glass', 'glass'];
    game.step(DASH);
    expect(game.player.dashCooldown).toBeGreaterThan(0);
    kill(game, ghost);
    expect(game.player.dashCooldown).toBe(0);
    expect(game.player.haste).toBeGreaterThan(0);
  });

  it('mines come in twos, and at level 3 pull ghosts in', () => {
    const { game, ghost } = versus([], 0);
    const p = game.player;
    p.upgrades = ['mines', 'mines', 'mines'];
    [p.x, p.y] = [ghost.x + 100, ghost.y];
    game.step(DASH);
    for (let i = 0; i < PLAYER.dashTicks; i++) game.step(0);
    expect(game.bombs).toHaveLength(2);
    let off = 0;
    for (let i = 0; i < 40; i++) {
      game.step(0);
      off = Math.max(off, ghost.offX);
    }
    expect(off).toBeGreaterThan(10);
  });

  it('orbital blades cut bullets out of the air at level 3', () => {
    const left = (level: number) => {
      const game = start(Array<UpgradeId>(level).fill('orbital'));
      const { x, y } = game.player;
      game.bullets.push(bullet({ x: x + UPGRADE.orbital.distance, y, hostile: true }));
      game.step(0);
      return game.bullets.length;
    };
    expect([left(2), left(3)]).toEqual([1, 0]);
  });
});

describe('combos', () => {
  const needs = (id: string): UpgradeId[] => [...COMBOS.find((c) => c.id === id)!.needs];

  it('pinball splits each bullet once, at a wall', () => {
    const game = start(needs('pinball'));
    game.player.x = ARENA.w - 60;
    game.step(FIRE);
    const before = game.bullets.length;
    for (let i = 0; i < 20; i++) game.step(0);
    expect(game.bullets).toHaveLength(before * 2);
  });

  it('last stand triples damage when the shield breaks', () => {
    const game = start(needs('lastStand'));
    const p = game.player;
    p.invuln = 0;
    game.bullets.push(bullet({ x: p.x, y: p.y, hostile: true }));
    game.step(0);
    game.step(FIRE);
    expect(game.bullets[0]!.damage).toBeCloseTo(p.build.damage * 3);
    for (let i = 0; i < COMBO.lastStand.ticks; i++) game.step(0);
    game.bullets = [];
    game.step(FIRE);
    expect(game.bullets[0]!.damage).toBeCloseTo(p.build.damage);
  });

  it('chain reaction sets off every mine, each bigger than the last', () => {
    const game = start([...needs('chain'), 'mines']);
    const drop = (game as unknown as { dropMine(s: unknown, owner: number): void });
    for (const x of [100, 300, 500]) drop.dropMine({ ...game.player, x, y: 100 }, 0);
    const radii: number[] = [];
    const go = (cmd: number) => {
      game.step(cmd);
      for (const e of game.events) if (e.type === 'explosion') radii.push(e.radius);
    };
    go(DASH);
    for (let i = 0; i < 16; i++) go(0);
    const mines = radii.filter((r) => [0, 1, 2].some((n) => Math.abs(r - game.player.build.mineRadius * (1 + n / 4)) < 0.01));
    expect(mines).toHaveLength(3);
    expect(radii.length).toBe(4);
  });

  it('railgun turns every fifth shot into a beam that reaches the wall', () => {
    const game = start(needs('railgun'));
    const p = game.player;
    p.x = 60;
    const far = core(ARENA.w - 30, p.y);
    let shots = 0;
    let beams = 0;
    for (let i = 0; i < 200 && beams === 0; i++) {
      game.cores = [far];
      game.bullets = [];
      game.step(FIRE);
      shots += count(game, 'shot');
      beams += count(game, 'beam');
    }
    expect([shots, beams]).toEqual([4, 1]);
    expect(far.hp).toBeLessThan(99);
  });

  it('a ghost’s railgun shows its line first, and stepping off it is enough', () => {
    for (const steps of [false, true]) {
      const { game, ghost } = versus(needs('railgun'), FIRE);
      const p = game.player;
      let warned = 0;
      for (let i = 0; i < 300 && count(game, 'beam') === 0; i++) {
        game.bullets = [];
        [p.x, p.y, p.invuln] = [ghost.x + 300, ghost.y + (steps && warned > 0 ? 40 : 0), 0];
        game.step(0);
        if (game.beams.length) warned++;
      }
      expect(warned).toBeGreaterThanOrEqual(40);
      expect(p.hearts).toBe(steps ? 99 : 98);
      expect(game.lastHurt?.how).toBe(steps ? 'time' : 'beam');
    }
  });

  it('bullet storm fires a full ring every few seconds, a ghost’s after a warning', () => {
    const game = start(needs('storm'));
    let rings = 0;
    for (let i = 0; i < COMBO.storm.every * 2 + 60; i++) {
      const before = game.bullets.length;
      game.step(FIRE);
      if (game.bullets.length - before >= COMBO.storm.bullets - 4) rings++;
    }
    expect(rings).toBe(2);
    const { game: other } = versus(needs('storm'), FIRE);
    let warned = 0;
    for (let i = 0; i < 400; i++) {
      other.step(0);
      if (other.bombs.some((b) => b.kind === 'storm')) warned++;
    }
    expect(warned).toBeGreaterThanOrEqual(COMBO.storm.ghostFuse);
  });

  it('boomerang bullets hit on the way out and again on the way back', () => {
    const game = start(needs('boomerang'));
    const { x, y } = game.player;
    const c = core(x + 100, y);
    game.cores = [c];
    game.step(FIRE);
    game.bullets = game.bullets.slice(0, 1); // without the one behind you
    for (let i = 0; i < 150; i++) game.step(0);
    expect(99 - c.hp).toBeCloseTo(game.player.build.damage * 2);
  });

  it('buzzsaw hurls the blades, which come back later', () => {
    const game = start(needs('buzzsaw'));
    game.step(DASH);
    expect(game.bullets.filter((b) => b.blade)).toHaveLength(COMBO.buzzsaw.least);
    expect(game.player.bladesOut).toBeGreaterThan(0);
    for (let i = 0; i < COMBO.buzzsaw.backAfter; i++) game.step(0);
    expect(game.player.bladesOut).toBe(0);
  });

  it('time bomb turns ghosts killed in slow motion into mines that hunt', () => {
    const { game, ghost } = versus([], 0);
    game.player.upgrades = needs('timeBomb');
    game.slowTicks = 500;
    kill(game, ghost);
    expect(game.bombs).toMatchObject([{ kind: 'mine', homes: true, owner: 0 }]);
    const c = core(ghost.x + 250, ghost.y);
    game.cores = [c];
    for (let i = 0; i < 150; i++) game.step(0);
    expect(c.hp).toBeLessThan(99);

    const other = versus(needs('timeBomb'), 0);
    kill(other.game, other.ghost);
    expect(other.game.bombs).toMatchObject([{ homes: true, owner: 1 }]);
  });
});

describe('the swap in round 10', () => {
  it('puts you where the ghost you broke was, unharmed, and only in that round', () => {
    for (const round of [5, 10]) {
      const game = new Game(3);
      while (game.round < round) {
        while (game.status === 'playing') {
          game.player.hearts = 3;
          game.step(0);
        }
        game.player.hearts = 3;
        game.nextRound();
      }
      const p = game.player;
      [p.x, p.y, p.invuln] = [100, 100, 0];
      const g = game.boss!.selves[0]!;
      kill(game, g);
      const swapped = p.x === g.x && p.y === g.y;
      expect(swapped).toBe(round === SWAP.round);
      if (swapped) for (let i = 0; i < 30; i++) game.step(0);
      expect(p.hearts).toBe(3);
      expect(hashGame(game)).toBeTypeOf('number');
    }
  });
});
