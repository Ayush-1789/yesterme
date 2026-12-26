import { describe, expect, it } from 'vitest';
import { ARENA, PLAYER } from '../src/config/balance';
import { BOSS, FIGHTER, GEAR, GEARS, HEIST, ONLINE_VERSION, PHASES, POSSESSION, type OnlineModeId } from '../src/config/online';
import type { Profile, Setup } from '../src/net/talk';
import { nextSides, planFor, problemWith, sidesOf } from '../src/online/room';
import { BTN, GONE, packCommand, withSlot } from '../src/sim/command';
import { Boss } from '../src/sim/online/boss';
import type { Fight, Plan } from '../src/sim/online/fight';
import { Heist } from '../src/sim/online/heist';
import { Possession } from '../src/sim/online/possession';
import { playMatch } from './onlineBot';

const plan = (mode: OnlineModeId, sides: number[], seed = 1): Plan => ({ mode, sides, seed, attacks: ['cage', 'mines', 'dark'] });
const wait = (f: Fight, ticks: number, commands: (seat: number) => number = () => 0) => {
  for (let i = 0; i < ticks; i++) f.step(f.ships.map((s) => commands(s.seat)));
};
/** Through upgrades and countdown. */
const go = <T extends Fight>(f: T): T => {
  for (let i = 0; i < 2000 && f.phase !== 'play'; i++) wait(f, 1, () => withSlot(0, 1));
  expect(f.phase).toBe('play');
  for (const s of f.ships) s.safe = 0;
  return f;
};
const shoot = packCommand(BTN.fire, 0);

describe('ships online', () => {
  const duel = () => {
    const f = go(new Possession(plan('possession', [0, 1, 2])));
    f.bodies = [];
    f.ships.forEach((s, i) => Object.assign(s, { x: 500 + i * 100, y: 360, safe: 0 }));
    f.ships[2]!.y = 60;
    return f;
  };

  it('never go down in fewer than four hits, whatever the upgrades', () => {
    for (const picks of [[], ...GEARS.map((g) => [g.id, g.id]), ['heavy', 'heavy', 'piercer', 'piercer'] as const]) {
      const f = duel();
      f.ships[0]!.picks = [...picks];
      f.ships[0]!.cooldown = 0;
      wait(f, 1, (seat) => (seat === 0 ? shoot : 0));
      for (const s of f.shots) expect(Math.ceil(FIGHTER.health / s.damage)).toBeGreaterThanOrEqual(4);
    }
    for (const hit of [POSSESSION.chaser.hit, POSSESSION.sniper.hit, POSSESSION.mine.hit, POSSESSION.laser.hit]) expect(POSSESSION.health / hit).toBeGreaterThan(4);
    for (const hit of [BOSS.charge.hit, BOSS.laser.hit, BOSS.mines.hit]) expect(BOSS.hunters / hit).toBeGreaterThan(4);
  });

  it('heal only after five seconds without a hit', () => {
    const f = duel();
    wait(f, 1, (seat) => (seat === 0 ? shoot : 0));
    wait(f, 20);
    const hurt = POSSESSION.health - FIGHTER.bullet;
    expect(f.ships[1]!.health).toBe(hurt);
    while (f.ships[1]!.unhurt < FIGHTER.healAfter) wait(f, 1);
    expect(f.ships[1]!.health).toBe(hurt);
    wait(f, 60);
    expect(f.ships[1]!.health).toBeCloseTo(hurt + 10);
  });

  it('dash through bullets, and lose a shield before health', () => {
    const f = duel();
    wait(f, 1, (seat) => (seat === 0 ? shoot : 0));
    wait(f, 3);
    wait(f, 9, (seat) => (seat === 1 ? packCommand(BTN.left | BTN.dash, 0) : 0));
    expect(f.ships[1]!.health).toBe(POSSESSION.health);
    const g = duel();
    g.ships[1]!.picks = ['shield'];
    wait(g, 40, (seat) => (seat === 0 ? shoot : 0));
    expect(g.ships[1]!.health).toBeLessThan(POSSESSION.health);
    expect(g.ships[1]!.shield).toBeGreaterThan(GEAR.shield.back[0] - 45);
  });
});

describe('Possession', () => {
  const round = (n = 3) => go(new Possession(plan('possession', Array.from({ length: n }, (_, i) => i))));
  const kill = (f: Possession, seat: number, by: number) => {
    Object.assign(f.ships[seat]!, { health: 1, safe: 0, x: 640, y: 360 });
    f.mines.push({ side: by, seat: by, x: 640, y: 360, arm: 0, life: 1, fuse: 1, trigger: 0, blast: 40, hit: 20, hidden: false });
    wait(f, 1);
  };

  it('turns the first death into a ghost, and a kill brings it back with half its health', () => {
    const f = round(4);
    f.ships.forEach((s, i) => Object.assign(s, { x: 100 + i * 60, y: 100 }));
    kill(f, 0, 1);
    expect(f.souls[0]).toMatchObject({ state: 'ghost', used: true });
    f.ships[0]!.x = 200;
    kill(f, 2, 0);
    expect(f.souls[0]!.state).toBe('alive');
    expect(f.ships[0]!.health).toBe(POSSESSION.health / 2);
    kill(f, 0, 1);
    expect(f.souls[0]!.state).toBe('out');
  });

  it('gives the round to the last ship alive, and the match to whoever wins two', () => {
    const f = round();
    for (let n = 0; n < 2; n++) {
      f.ships.forEach((s, i) => Object.assign(s, { x: 100 + i * 60, y: 100 }));
      kill(f, 1, 0);
      kill(f, 2, 0);
      expect(f.phase).toBe('rest');
      wait(f, PHASES.rest);
      if (n === 0) {
        expect(f.phase).toBe('pick');
        go(f);
        expect(f.ships.map((s) => s.picks.length)).toEqual([1, 1, 1]);
      }
    }
    expect(f.phase).toBe('over');
    expect(f.winners).toEqual([0]);
  });

  it('lets a ghost take over a Chaser after a short wait, and lunge', () => {
    const f = round();
    kill(f, 0, 1);
    const body = f.bodies.find((b) => b.kind === 'chaser')!;
    Object.assign(f.ships[0]!, { x: body.x, y: body.y });
    f.bodies = [body];
    wait(f, 10, (seat) => (seat === 0 ? shoot : 0));
    expect(body.seat).toBe(-1);
    wait(f, POSSESSION.wait, (seat) => (seat === 0 ? shoot : 0));
    expect(f.bodies[0]).toMatchObject({ seat: 0, solid: true });
  });

  it('always ends, because the arena shrinks to nothing', () => {
    const f = round(4);
    wait(f, POSSESSION.edge.until + 1200);
    expect(f.results.length).toBeGreaterThan(0);
  });
});

describe('Heist', () => {
  it('brings your last round back as crew that hauls again', () => {
    const f = go(new Heist(plan('heist', [0, 1])));
    const [x, y] = HEIST.nodes[3];
    const home = Heist.vault(0);
    const route = (seat: number) => {
      if (seat) return 0;
      const s = f.ships[0]!;
      const to = s.load ? home : { x, y };
      return packCommand((to.x > s.x + 6 ? BTN.right : to.x < s.x - 6 ? BTN.left : 0) | (to.y > s.y + 6 ? BTN.down : to.y < s.y - 6 ? BTN.up : 0), 0);
    };
    const playing = () => f.phase === 'play';
    while (playing()) wait(f, 1, route);
    const first = f.vaults[0]!;
    expect(first).toBeGreaterThan(3);
    go(f);
    expect(f.bodies.filter((b) => b.kind === 'crew' && b.seat === 0)).toHaveLength(1);
    while (playing()) wait(f, 1);
    expect(f.vaults[0]! - first).toBeGreaterThanOrEqual(first - 2);
  });

  it('lets you pull cores out of the rival’s vault, and drops them when you go down', () => {
    const f = go(new Heist(plan('heist', [0, 1])));
    f.vaults = [0, 9];
    Object.assign(f.ships[0]!, Heist.vault(1));
    f.ships[1]!.x = 640;
    wait(f, HEIST.raid * 5);
    expect(f.ships[0]!.load).toBe(HEIST.carry);
    expect(f.vaults[1]).toBe(9 - HEIST.carry);
    f.ships[0]!.health = 1;
    f.mines.push({ side: 1, seat: 1, x: f.ships[0]!.x, y: f.ships[0]!.y, arm: 0, life: 1, fuse: 1, trigger: 0, blast: 40, hit: 20, hidden: false });
    wait(f, 1);
    expect(f.cores.filter((c) => c.node < 0)).toHaveLength(HEIST.carry);
    wait(f, HEIST.down + 1);
    expect(f.ships[0]!.in).toBe(true);
  });

  it('goes into overtime when it is level, and the first to be ahead wins', () => {
    const f = new Heist(plan('heist', [0, 1]));
    for (let i = 0; i < 40_000 && !f.overtime; i++) wait(f, 1, () => withSlot(0, 2));
    expect(f.round).toBe(HEIST.rounds);
    f.vaults[1]!++;
    wait(f, PHASES.rest + 2);
    expect(f.winners).toEqual([1]);
  });
});

describe('Be the boss', () => {
  const fight = () => {
    const f = go(new Boss(plan('boss', [0, 1, 1, 1])));
    f.energy = BOSS.energy;
    return f;
  };

  it('opens the armour opposite of the attack, where bullets do far more', () => {
    const f = fight();
    const boss = f.ships[0]!;
    const hit = (x: number, aim: number) => {
      boss.x = 640;
      boss.y = 360;
      Object.assign(f.ships[1]!, { x, y: 360, cooldown: 0, safe: 0 });
      const before = boss.health;
      wait(f, 12, (seat) => (seat === 1 ? packCommand(BTN.fire, aim) : 0));
      f.shots = [];
      return before - boss.health;
    };
    f.ships[2]!.y = f.ships[3]!.y = 60;
    const closed = hit(500, 0);
    wait(f, 1, (seat) => (seat === 0 ? packCommand(BTN.fire, 0) : 0));
    while (f.act) wait(f, 1);
    f.shots = [];
    expect(hit(500, 0)).toBeGreaterThan(closed * 5);
  });

  it('is stunned after charging into a wall', () => {
    const f = fight();
    wait(f, 1, (seat) => (seat === 0 ? packCommand(BTN.dash, 0) : 0));
    while (f.act) wait(f, 1);
    expect(f.weak).toMatchObject({ all: true });
    expect(f.ships[0]!.x).toBe(ARENA.w - BOSS.radius);
  });

  it('cages one player until a friend breaks it open', () => {
    const f = fight();
    Object.assign(f.ships[0]!, { x: 1100, y: 100 });
    Object.assign(f.ships[1]!, { x: 500, y: 360 });
    const aim = 400; // towards the first of them, more or less
    wait(f, 1, (seat) => (seat === 0 ? withSlot(packCommand(0, aim), 1) : 0));
    while (f.act) wait(f, 1);
    const cage = f.bodies.find((b) => b.kind === 'cage')!;
    const caged = f.ships[cage.seat]!;
    wait(f, 90, (seat) => (seat === caged.seat ? packCommand(BTN.right | BTN.dash, 0) : 0));
    expect(Math.hypot(caged.x - cage.x, caged.y - cage.y)).toBeLessThan(BOSS.cage.radius);
    const friend = f.hunters.find((s) => s !== caged)!;
    Object.assign(friend, { x: cage.x - 150, y: cage.y });
    wait(f, 130, (seat) => (seat === friend.seat ? shoot : 0));
    expect(f.bodies.some((b) => b.kind === 'cage')).toBe(false);
  });

  it('pauses at half health for upgrades, and then has your past ready once', () => {
    const f = fight();
    wait(f, 700, (seat) => (seat ? shoot : 0));
    f.ships[0]!.health = f.ships[0]!.most / 2;
    wait(f, 1);
    expect(f.phase).toBe('pick');
    expect(f.ships.map((s) => s.offers.length)).toEqual([0, 3, 3, 3]);
    go(f);
    expect(f.ships.map((s) => s.picks.length)).toEqual([0, 2, 2, 2]);
    const ult = packCommand(BTN.ultimate, 0);
    wait(f, BOSS.past.warn + 5, (seat) => (seat ? 0 : ult));
    expect(f.bodies.filter((b) => b.kind === 'past').length).toBe(3);
    expect(f.past).toBe('used');
  });

  it('lets friends bring each other back, and ends when all are down', () => {
    const f = fight();
    f.ships.forEach((s, i) => i && Object.assign(s, { x: 200 + i * 30, y: 600, health: 1 }));
    const drop = (seat: number) => {
      const s = f.ships[seat]!;
      s.safe = 0;
      f.shots.push({ id: 900, side: 0, seat: 0, x: s.x, y: s.y - 8, vx: 0, vy: 1, aim: 256, speed: 1, left: 9, damage: 15, radius: 5, bounces: 0, turn: 0, pierces: false, ball: true, hit: [] });
      wait(f, 1);
    };
    drop(1);
    expect(f.ships[1]!.in).toBe(false);
    wait(f, BOSS.revive.ticks + 1);
    expect(f.ships[1]).toMatchObject({ in: true });
    for (const s of f.hunters) Object.assign(s, { health: 1, picks: [] });
    [1, 2, 3].forEach(drop);
    expect(f.winners).toEqual([0]);
  });

  it('is over when the boss leaves, or time runs out', () => {
    const f = fight();
    wait(f, 1, (seat) => (seat ? 0 : GONE));
    expect(f.winners).toEqual([1]);
    const g = fight();
    wait(g, BOSS.ticks + 1);
    expect(g.winners).toEqual([0]);
  });
});

describe('whole matches', () => {
  for (const [mode, sides] of [['possession', [0, 1, 2]], ['possession', [0, 1, 2, 3]], ['heist', [0, 1]], ['heist', [0, 1, 0, 1]], ['boss', [1, 0]], ['boss', [0, 1, 1, 1]]] as const) {
    it(`${mode} with ${sides.length} ends, stays in the arena and copies exactly`, () => {
      const f = playMatch(plan(mode, [...sides], 3), (now) => {
        for (const s of now.ships) {
          if (!(s.x >= PLAYER.radius - 1 && s.x <= ARENA.w && s.y >= 0 && s.y <= ARENA.h && s.health >= 0)) throw new Error(`seat ${s.seat} at ${s.x}, ${s.y}`);
        }
        if (now.tick % 500 !== 0) return;
        const [a, b] = [now.copy(), now.copy()];
        for (const c of [a, b]) wait(c, 30, () => shoot);
        expect(a.hash()).toBe(b.hash());
        expect(a.hash()).not.toBe(now.hash());
      });
      expect(f.phase).toBe('over');
    });
  }
});

describe('the lobby', () => {
  const people = (n: number): Profile[] => Array.from({ length: n }, (_, i) => ({
    page: 10 + i, name: `P${i}`, version: ONLINE_VERSION, busy: false, attacks: i ? ['laser', 'hole', 'cage'] : ['laser', 'hole', 'summon'],
  }));
  const setup = (mode: OnlineModeId, more: Partial<Setup> = {}): Setup => ({ mode, boss: 0, right: [], ...more });

  it('knows how many each mode is for', () => {
    const fits = (mode: OnlineModeId) => [1, 2, 3, 4].filter((n) => !problemWith(setup(mode), people(n)));
    expect([fits('possession'), fits('heist'), fits('boss')]).toEqual([[3, 4], [2, 4], [2, 3, 4]]);
    expect(problemWith(setup('boss'), [...people(2), { ...people(3)[2]!, version: 0 }])).toContain('reload');
  });

  it('goes through all bosses and all ways to make teams', () => {
    const four = people(4);
    let s = setup('heist');
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      seen.add(sidesOf(s, four).join(''));
      s = nextSides(s, four);
    }
    expect([...seen].sort()).toEqual(['0011', '0101', '0110']);
    s = nextSides(setup('boss'), four);
    expect(sidesOf(s, four)).toEqual([1, 0, 1, 1]);
    expect(planFor(s, four, 1).attacks).toEqual(['laser', 'hole', 'cage']);
  });
});
