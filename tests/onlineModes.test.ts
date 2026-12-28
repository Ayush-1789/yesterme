import { describe, expect, it } from 'vitest';
import { ARENA, PLAYER } from '../src/config/balance';
import { BOSS, FIGHTER, GEAR, GEARS, HEIST, ONLINE_ARENAS, ONLINE_VERSION, PHASES, PLACES, POSSESSION, ULTS, type OnlineModeId } from '../src/config/online';
import type { Profile, Setup } from '../src/net/talk';
import { verdict } from '../src/online/hud';
import { botsIn, changeBots, everyone, nextSides, planFor, problemWith, readSetup, sidesOf } from '../src/online/room';
import { BTN, GONE, packCommand, withSlot } from '../src/sim/command';
import { advance, createFight } from '../src/sim/online';
import { Boss } from '../src/sim/online/boss';
import type { Fight, Plan } from '../src/sim/online/fight';
import { Heist } from '../src/sim/online/heist';
import { mouthsOf } from '../src/sim/online/places';
import { Possession } from '../src/sim/online/possession';
import { planOf, playMatch } from './onlineBot';

const plan = (mode: OnlineModeId, sides: number[], seed = 1, more: Partial<Plan> = {}): Plan => planOf(mode, sides, { seed, attacks: ['cage', 'mines', 'dark'], ...more });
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
    for (const hit of [BOSS.charge.hit, BOSS.laser.hit, BOSS.mines.hit]) expect(BOSS.hunters[2] / hit).toBeGreaterThan(4);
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

  it('has a golden core each round, worth five and too heavy to dash with', () => {
    const f = go(new Heist(plan('heist', [0, 1])));
    f.cores = [];
    f.nodes = f.nodes.map(() => 9999);
    Object.assign(f.ships[0]!, { x: HEIST.gold.x, y: HEIST.gold.y });
    f.ships[1]!.y = 60;
    wait(f, HEIST.gold.from - 1);
    expect(f.ships[0]!.gold).toBe(false);
    wait(f, 1);
    expect(f.ships[0]!.gold).toBe(true);
    wait(f, 5, () => packCommand(BTN.dash | BTN.left, 0));
    expect(f.ships[0]!.x).toBeGreaterThan(HEIST.gold.x - 20);
    f.ships[0]!.health = 1;
    f.ships[0]!.safe = 0;
    f.hurt(f.ships[0]!, 5, 1);
    expect(f.gold.seat).toBe(-1);
    Object.assign(f.ships[1]!, { x: f.gold.x, y: f.gold.y });
    wait(f, 1);
    expect(f.gold.seat).toBe(1);
    Object.assign(f.ships[1]!, Heist.vault(1));
    wait(f, 1);
    expect(f.vaults).toEqual([0, HEIST.gold.worth]);
    expect(f.gold.banked).toBe(true);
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
    wait(f, 1, (seat) => (seat === 0 ? withSlot(0, 2) : 0));
    while (f.act) wait(f, 1);
    f.shots = [];
    expect(hit(500, 0)).toBeGreaterThan(closed * 5);
  });

  it('fires its cannon where it points, while it flies and without a weak spot', () => {
    const f = fight();
    const [boss, first] = [f.ships[0]!, f.ships[1]!];
    Object.assign(boss, { x: 640, y: 360 });
    f.hunters.forEach((s) => Object.assign(s, { x: 100, y: 60 }));
    wait(f, BOSS.cannon.warn + 1, (seat) => (seat ? 0 : packCommand(BTN.fire | BTN.down, 256)));
    expect(f.shots).toHaveLength(BOSS.cannon.shells);
    expect(f.shots[1]!).toMatchObject({ aim: 256, side: 0 });
    expect(f.weak.left).toBe(0);
    expect(f.energy).toBe(BOSS.energy);
    expect(boss.y).toBeGreaterThan(380);
    f.shots = [];
    Object.assign(first, { x: 640, y: 660, safe: 0 });
    wait(f, 90, (seat) => (seat ? 0 : packCommand(BTN.fire, 256)));
    expect(first.health).toBeLessThan(first.most);
  });

  it('lets you steer the laser, and aim a charge until just before it starts', () => {
    const f = fight();
    const boss = f.ships[0]!;
    Object.assign(boss, { x: 640, y: 360 });
    wait(f, 1, (seat) => (seat ? 0 : packCommand(BTN.dash, 0)));
    wait(f, 10, (seat) => (seat ? 0 : packCommand(0, 300)));
    expect(f.act).toMatchObject({ id: 'charge', aim: 300 });
    while (f.act!.warn > BOSS.lock - 2) wait(f, 1, (seat) => (seat ? 0 : packCommand(0, 300)));
    wait(f, 5, (seat) => (seat ? 0 : packCommand(0, 700)));
    expect(f.act!.aim).toBe(300);
    const g = go(new Boss(plan('boss', [0, 1], 1, { attacks: ['laser', 'hole'] })));
    g.energy = BOSS.energy;
    wait(g, 1, (seat) => (seat ? 0 : withSlot(packCommand(0, 512), 1)));
    while (g.beams[0]!.warn > 0) wait(g, 1, (seat) => (seat ? 0 : packCommand(0, 512)));
    wait(g, 20, (seat) => (seat ? 0 : packCommand(0, 600)));
    expect(g.beams[0]!.aim).toBeGreaterThan(540);
    expect(g.beams[0]!.aim).toBeLessThan(600);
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
      f.shots.push({ id: 900, side: 0, seat: 0, x: s.x, y: s.y - 8, vx: 0, vy: 1, aim: 256, speed: 1, left: 9, damage: 15, radius: 5, bounces: 0, turn: 0, pierces: false, ball: true, hit: [], still: 0, bent: 0 });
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

describe('ultimates online', () => {
  const near = (ships: Plan['ships']) => {
    const f = go(new Possession(plan('possession', [0, 1, 2], 1, { ships })));
    f.bodies = [];
    f.ships.forEach((s, i) => Object.assign(s, { x: 500 + i * 120, y: 360, safe: 0, charge: ULTS.charge }));
    f.ships[2]!.x = 1200;
    return f;
  };
  const ult = (f: Fight) => wait(f, 1, (seat) => (seat === 0 ? packCommand(BTN.ultimate, 0) : 0));
  const bullet = (f: Fight) => {
    f.launch({ side: 1, seat: 1, x: 600, y: 360, aim: 512, speed: 5, left: 500, damage: 15, radius: 5, ball: false });
    return f.shots[0]!;
  };

  it('take less than a quarter of anybody’s health', () => {
    for (const hit of [ULTS.nova.hit, ULTS.decoy.hit]) expect(FIGHTER.health / hit).toBeGreaterThanOrEqual(4);
  });

  it('need charging, which hits speed up', () => {
    const f = near(['dart', 'dart', 'dart']);
    f.ships[0]!.charge = 0;
    ult(f);
    expect(f.ships[1]!.health).toBe(POSSESSION.health);
    wait(f, 1, (seat) => (seat === 0 ? shoot : 0));
    wait(f, 20);
    expect(f.ships[0]!.charge).toBe(22 + ULTS.hit);
  });

  it('Nova clears bullets and hurts whoever is near', () => {
    const f = near(['dart', 'dart', 'dart']);
    bullet(f);
    ult(f);
    expect(f.shots).toHaveLength(0);
    expect(f.ships.map((s) => s.health)).toEqual([200, 200 - ULTS.nova.hit, 200]);
    expect(f.ships[0]!.charge).toBe(0);
  });

  it('Decoy hides you, draws fire and blows up', () => {
    const f = near(['drifter', 'dart', 'dart']);
    ult(f);
    expect(f.targets(1).map((t) => t.x)).not.toContain(f.ships[0]!.x);
    expect(f.targets(1)).toHaveLength(2);
    f.bodies[0]!.work = 256;
    Object.assign(f.bodies[0]!, { x: f.ships[1]!.x, y: f.ships[1]!.y - 20, act: 2 });
    f.ships[1]!.safe = 0;
    wait(f, 2);
    expect(f.bodies).toHaveLength(0);
    expect(f.ships[1]!.health).toBe(200 - ULTS.decoy.hit);
    wait(f, ULTS.decoy.ticks);
    expect(f.ships[0]!.cloak).toBe(0);
  });

  it('Time stop holds rivals and their bullets, who then take half', () => {
    const f = near(['longshot', 'dart', 'dart']);
    const b = bullet(f);
    ult(f);
    const { x } = f.ships[1]!;
    const at = b.x;
    wait(f, 60, () => packCommand(BTN.right, 0));
    expect(f.ships[1]!.x).toBe(x);
    expect(b.x).toBe(at);
    f.hurt(f.ships[1]!, 20, 0);
    expect(f.ships[1]!.health).toBe(190);
    wait(f, 70, () => packCommand(BTN.right, 0));
    expect(f.ships[1]!.x).toBeGreaterThan(x);
  });

  it('Betrayal turns bullets around and sends a copy of you', () => {
    const f = near(['phantom', 'dart', 'dart']);
    const b = bullet(f);
    ult(f);
    expect(b).toMatchObject({ side: 0, seat: 0 });
    expect(b.vx).toBeGreaterThan(0);
    wait(f, 120);
    expect(f.ships[1]!.health).toBeLessThan(200 - 15);
    wait(f, ULTS.betrayal.ticks);
    expect(f.bodies).toHaveLength(0);
  });
});

describe('arenas online', () => {
  const at = (arena: Plan['arena']) => {
    const f = go(new Heist(plan('heist', [0, 1], 1, { arena })));
    f.ships[1]!.y = 60;
    return f;
  };

  it('Bumpers throw ships away and send bullets back', () => {
    const f = at('bumpers');
    const [x, y] = PLACES.bumpers[2];
    Object.assign(f.ships[0]!, { x: x - 110, y });
    wait(f, 1, (seat) => (seat ? 0 : shoot));
    const b = f.shots[0]!;
    wait(f, 5);
    expect(b.vx).toBeLessThan(0);
    wait(f, 25, (seat) => (seat ? 0 : packCommand(BTN.right, 0)));
    expect(Math.hypot(f.ships[0]!.x - x, f.ships[0]!.y - y)).toBeGreaterThan(PLACES.bumpers[2][2]);
  });

  it('Wormholes carry ships across, and turn one bullet into three', () => {
    const f = at('wormholes');
    const [from, to] = mouthsOf(f.scene!) as [{ x: number; y: number }, { x: number; y: number }];
    Object.assign(f.ships[0]!, from);
    f.launch({ side: 0, seat: 0, x: from.x, y: from.y, aim: 0, speed: 1, left: 50, damage: 15, radius: 5, ball: false });
    wait(f, 1);
    expect(Math.hypot(f.ships[0]!.x - to.x, f.ships[0]!.y - to.y)).toBeLessThan(5);
    expect(f.shots).toHaveLength(3);
    wait(f, 5);
    expect(f.shots).toHaveLength(3);
    expect(Math.hypot(f.ships[0]!.x - to.x, f.ships[0]!.y - to.y)).toBeLessThan(15);
  });
});

describe('computer players', () => {
  it('work out the same moves on a copy of the match', () => {
    const f = createFight(plan('boss', [0, 1, 1], 4, { bots: [true, true, false] }));
    for (let i = 0; i < 1500; i++) advance(f, [0, 0, shoot]);
    const [a, b] = [f.copy(), f.copy()];
    for (let i = 0; i < 300; i++) for (const c of [a, b]) advance(c, [0, 0, shoot]);
    expect(a.hash()).toBe(b.hash());
    expect(Math.hypot(a.ships[1]!.x - 200, a.ships[1]!.y - 360)).toBeGreaterThan(5);
  });
});

describe('whole matches', () => {
  for (const arena of ONLINE_ARENAS) {
    it(`end in ${arena} too, with every ship`, () => {
      const more = { arena, ships: ['dart', 'drifter', 'longshot', 'phantom'] } as const;
      for (const [mode, sides] of [['possession', [0, 1, 2, 3]], ['heist', [0, 1, 0, 1]], ['boss', [0, 1, 1, 1]]] as const) {
        expect(playMatch(plan(mode, [...sides], 2, more)).phase).toBe('over');
      }
    });
  }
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
    page: 10 + i, name: `P${i}`, version: ONLINE_VERSION, busy: false, attacks: i ? ['laser', 'cage'] : ['laser', 'hole'], ship: 'dart', again: false,
  }));
  const setup = (mode: OnlineModeId, more: Partial<Setup> = {}): Setup => ({ mode, boss: 0, right: [], bots: 0, arena: null, ...more });

  it('knows how many each mode is for', () => {
    const fits = (mode: OnlineModeId) => [1, 2, 3, 4].filter((n) => !problemWith(setup(mode), people(n)));
    expect([fits('possession'), fits('heist'), fits('boss')]).toEqual([[3, 4], [2, 4], [2, 3, 4]]);
    expect(problemWith(setup('boss'), [...people(2), { ...people(3)[2]!, version: 0 }])).toContain('reload');
  });

  it('fills empty places with computer players', () => {
    const count = (mode: OnlineModeId, n: number, bots = 0) => botsIn(setup(mode, { bots }), n);
    // Nobody is made to play alone with them, but may.
    expect([count('possession', 1), count('possession', 2), count('possession', 3), count('heist', 3), count('boss', 2)]).toEqual([0, 1, 0, 1, 0]);
    expect([count('heist', 1, 1), count('heist', 2, 1), count('boss', 4, 3)]).toEqual([1, 2, 0]);
    expect(changeBots(setup('possession'), 2, true)!.bots).toBe(2);
    expect(changeBots(setup('possession'), 2, false)).toBeNull();
    expect(changeBots(setup('heist', { bots: 1 }), 1, false)!.bots).toBe(0);
    const s = setup('boss', { bots: 2, boss: -1, arena: 'bumpers' });
    const all = everyone(s, people(2));
    expect(planFor(s, all, 9)).toMatchObject({ sides: [1, 1, 0, 1], bots: [false, false, true, true], arena: 'bumpers', attacks: { length: 2 } });
    expect(problemWith(s, all)).toBeNull();
    expect(readSetup({ ...s, bots: 99, arena: 'nowhere' as never })).toMatchObject({ bots: 4, arena: null });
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
    expect(planFor(s, four, 1).attacks).toEqual(['laser', 'cage']);
  });
});

describe('a friend who leaves', () => {
  const cast = { seat: 0, names: ['Ann', 'Ben', 'Cas', 'Dee'], colors: [0, 0, 0, 0] };
  const without = (f: Fight, gone: number[]) => {
    for (let i = 0; i < 60 * 600 && f.phase !== 'over'; i++) advance(f, f.ships.map((s) => (gone.includes(s.seat) ? GONE : 0)));
    return verdict(f, cast);
  };

  it('is named when that ends the match', () => {
    const end = without(new Heist(plan('heist', [0, 1])), [1]);
    expect(end).toMatchObject({ title: 'Ben left the match', won: true });
    expect(end.body).toContain('ended early');
  });

  it('is only mentioned when the match goes on', () => {
    const end = without(new Heist(plan('heist', [0, 1, 0, 1])), [1]);
    expect(end.title).not.toContain('Ben');
    expect(end.body).toContain('Ben left the match.');
  });
});
