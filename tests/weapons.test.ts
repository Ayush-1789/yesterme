import { describe, expect, it } from 'vitest';
import { BULLET, CORE, PLAYER, ROUND } from '../src/config/balance';
import { FRIEND, GRAB } from '../src/config/grab';
import { SURPRISE } from '../src/config/surprises';
import { UPGRADES, type UpgradeId } from '../src/config/upgrades';
import { WEAPON, WEAPONS, WEAPON_IDS, type WeaponId } from '../src/config/weapons';
import { hashGame, replayRun } from '../src/replay/runLog';
import { TRACK_THROW } from '../src/replay/track';
import { buildOf } from '../src/sim/build';
import { BTN, packCommand } from '../src/sim/command';
import { Game, type Ghost } from '../src/sim/game';
import { challengeCode, parseChallenge } from '../src/ui/challenge';
import { casual, grabby, playBot } from './bot';
import { bullet } from './bullet';

const FIRE = packCommand(BTN.fire, 0);
const GRABS = packCommand(BTN.grab, 0);
const core = (x: number, y: number, hp = 99) => ({ x, y, hp, bornTick: 0, bladeReady: 0 });
const count = (game: Game, type: string) => game.events.filter((e) => e.type === type).length;

/** Round 1 with this weapon, in the middle of an empty arena. */
const armed = (weapon: WeaponId, picks: UpgradeId[] = []): Game => {
  const game = new Game(5, 'medium', 'classic', { weapon });
  game.player.upgrades = [...picks];
  (game as unknown as { beginRound(): void }).beginRound();
  game.cores = [];
  Object.assign(game.player, { x: 300, y: 360, hearts: 99 });
  return game;
};
/** On to a later round, doing nothing. */
const later = (game: Game, round: number): Game => {
  while (game.round < round) {
    game.player.hearts = 99;
    if (game.status === 'playing') game.step(0);
    else {
      game.offers = [];
      game.nextRound(null, game.mustErase ? game.tracks[0]!.round : null);
    }
  }
  game.cores = [];
  game.surprises = null;
  game.player.hearts = 99;
  return game;
};

describe('wider bullets', () => {
  it('are yours only, and never harder for you to dodge', () => {
    const game = armed('blaster');
    game.step(FIRE);
    expect(game.bullets[0]!.radius).toBe(BULLET.radius + BULLET.wider);
    game.addBullet(0, 0, 0, { hostile: true, owner: 1 });
    expect(game.bullets[1]!.radius).toBe(BULLET.radius);
    // Your own after a bounce, with Double bounce: it passes where it always did.
    const wide = armed('blaster');
    wide.player.invuln = 0;
    const gap = PLAYER.radius + BULLET.radius + 1;
    wide.bullets.push(bullet({ x: 300, y: 360 + gap, wild: true }));
    wide.step(0);
    expect(count(wide, 'playerHit')).toBe(0);
  });

  it('stay narrower than those of Heavy shot', () => {
    expect(buildOf(['heavy']).bulletRadius).toBeGreaterThan(buildOf([]).bulletRadius + 3);
    expect(buildOf(['heavy']).hostileRadius).toBe(8);
  });
});

describe('weapons', () => {
  it('replay exactly in every hand, and your ghosts have them too', { timeout: 40000 }, () => {
    for (const weapon of WEAPON_IDS) {
      const { game, log, hashes } = playBot(3, 6, true, 'medium', 'classic', { weapon }, grabby(casual(3)));
      const replayed: number[] = [];
      replayRun(JSON.parse(JSON.stringify(log)), (g) => replayed.push(hashGame(g)));
      expect(replayed.join() === hashes.join(), weapon).toBe(true);
      expect(game.tracks.length).toBeGreaterThan(1);
      expect(game.tracks.every((t) => t.weapon === weapon)).toBe(true);
    }
  });

  it('offer no upgrade that would do nothing', () => {
    for (const weapon of WEAPON_IDS) {
      const { useless } = WEAPONS[weapon];
      for (const { id } of UPGRADES) {
        const { picks: _, combos: __, ...plain } = buildOf([], 'dart', weapon);
        const { picks: ___, combos: ____, ...more } = buildOf([id], 'dart', weapon);
        if (!useless.includes(id)) expect(more, `${weapon} ${id}`).not.toEqual(plain);
      }
      for (let seed = 1; seed < 30 && useless.length; seed++) {
        const game = later(new Game(seed, 'medium', 'classic', { weapon }), 1);
        game.progress = 99;
        while (game.status === 'playing') game.step(0);
        expect(game.offers).toHaveLength(3);
        expect(game.offers.some((id) => useless.includes(id))).toBe(false);
      }
    }
  });

  it('shotgun: strong up close, nothing from afar', () => {
    const hit = (away: number) => {
      const game = armed('shotgun');
      const c = core(300 + away, 360);
      game.cores = [c];
      game.step(FIRE);
      for (let i = 0; i < 60; i++) game.step(0);
      return 99 - c.hp;
    };
    expect(hit(60)).toBeGreaterThan(CORE.hp * 2);
    expect(hit(500)).toBe(0);
  });

  it('charge beam: grows with the charge, goes through everything, and keeps the aim you let go with', () => {
    const shot = (ticks: number) => {
      const game = armed('beam');
      const [near, far] = [core(400, 360), core(650, 360)];
      game.cores = [near, far];
      for (let i = 0; i < ticks; i++) game.step(FIRE);
      if (ticks < WEAPON.beam.full) game.step(packCommand(0, 256));
      expect(near.hp).toBeCloseTo(far.hp);
      return 99 - near.hp;
    };
    expect(shot(1)).toBeGreaterThan(0);
    expect(shot(30)).toBeGreaterThan(shot(10));
    expect(shot(WEAPON.beam.full)).toBeCloseTo(BULLET.damage * (WEAPON.beam.least + WEAPON.beam.most));
  });

  it('boomerang blade: cuts on both ways and can be thrown again once caught', () => {
    const game = armed('blade');
    const c = core(420, 360);
    game.cores = [c];
    game.step(FIRE);
    let caught = 0;
    for (let i = 0; i < 200 && game.bullets.length; i++) {
      // It finds you wherever you go.
      game.step(packCommand(BTN.up, 0));
      caught += count(game, 'caught');
    }
    expect(caught).toBe(1);
    expect(game.player.fireCooldown).toBe(0);
    expect(99 - c.hp).toBeGreaterThanOrEqual(game.player.build.damage);
  });

  it('stay at home where a twist has a weapon of its own', () => {
    const game = new Game(1, 'medium', 'obsession', { weapon: 'shotgun', twist: 'oneBullet' });
    expect(game.weapon).toBe('blaster');
    expect(new Game(1, 'medium', 'obsession', { weapon: 'shotgun', twist: 'lava' }).weapon).toBe('shotgun');
  });

  it('travel along with a challenge', () => {
    const c = { seed: 9, score: 10, round: 3, difficulty: 'hard', mode: 'obsession', twist: 'echo', ship: 'phantom' } as const;
    for (const weapon of WEAPON_IDS) expect(parseChallenge(challengeCode({ ...c, weapon }))).toMatchObject({ ...c, weapon });
  });
});

/** Round 2 with a hostile bullet right beside you, caught. */
const holding = (round = 2): Game => {
  const game = later(new Game(4), round);
  const p = game.player;
  p.invuln = 0;
  game.ghosts.forEach((g) => (g.shielded = true)); // out of the way
  game.step(0);
  game.addBullet(p.x + 70, p.y, 512, { hostile: true, owner: 1 });
  game.step(GRABS);
  expect(count(game, 'caughtBullet')).toBe(1);
  return game;
};

describe('grab and throw', () => {
  it('holds on until you let go, then breaks a ghost, which turns', () => {
    const game = holding();
    const p = game.player;
    for (let i = 0; i < 30; i++) game.step(GRABS | BTN.fire);
    expect(game.hands.held).toEqual([1]);
    expect(game.bullets.some((b) => !b.hostile)).toBe(false); // no shooting meanwhile
    const g = game.ghosts[0]!;
    const { x, y } = g;
    [p.x, p.y] = [x - 60 < 20 ? x + 60 : x - 60, y];
    p.invuln = 60;
    g.shielded = false;
    const aim = p.x < x ? 0 : 512;
    game.step(packCommand(BTN.grab, aim));
    game.step(packCommand(0, aim));
    expect(count(game, 'thrown')).toBe(1);
    expect(game.path.flags[game.tick - 1]! & TRACK_THROW).toBeTruthy();
    for (let i = 0; i < 20 && g.alive; i++) game.step(0);
    expect(g.alive).toBe(false);
    expect(game.turned).toEqual([1]);

    // Next round it is a friend, that neither hurts you nor can be hurt.
    later(game, 3);
    const friend = game.ghosts.find((o) => o.friend)!;
    expect(friend.round).toBe(1);
    expect(game.ghosts.filter((o) => !o.friend).map((o) => o.round)).toEqual([2]);
    expect(game.canHurt(friend)).toBe(false);
    game.ghosts = [friend];
    let helped = 0;
    for (let i = 0; i < 300; i++) {
      Object.assign(game.player, { x: friend.x, y: friend.y, invuln: 0 });
      game.cores = [core(friend.x + 100, friend.y)];
      game.step(0);
      helped += count(game, 'coreHit');
      expect(count(game, 'playerHit')).toBe(0);
    }
    expect(helped).toBeGreaterThan(3);
    later(game, 4);
    expect(game.ghosts.some((o) => o.friend)).toBe(false);
  });

  it('ends by itself, and a miss costs you time', () => {
    const game = holding();
    let thrown = 0;
    for (let i = 0; i <= GRAB.hold; i++) {
      game.step(GRABS);
      thrown += count(game, 'thrown');
    }
    expect(thrown).toBe(1);
    const idle = later(new Game(4), 2);
    idle.ghosts = [];
    idle.step(0);
    for (let i = 0; i <= GRAB.open; i++) idle.step(GRABS);
    expect(idle.hands.open).toBeLessThanOrEqual(0);
    expect(idle.hands.rest).toBeGreaterThan(0);
  });

  it('leaves a boss enough ghosts, and the friends fly along', () => {
    const game = later(new Game(4), 4);
    game.turned = [1, 2, 3];
    later(game, 5);
    expect(game.boss!.selves).toHaveLength(FRIEND.bossKeeps);
    const friend = game.ghosts.find((g) => g.friend)!;
    const seen = new Set<number>();
    for (let i = 0; i < ROUND.ticks + 200; i++) {
      game.player.hearts = 99;
      game.step(0);
      seen.add(game.ghosts.filter((g) => g.friend).length);
      expect(friend.ally).toBe(1);
    }
    expect([...seen]).toEqual([2]);
  });
});

describe('surprises', () => {
  const start = (kind: 'meteors' | 'rush' | 'bounty') => {
    const fresh = new Game(4);
    later(fresh, 1);
    while (fresh.status === 'playing') fresh.step(0);
    fresh.player.hearts = 99;
    fresh.nextRound();
    const s = fresh.surprises!;
    s.start(kind);
    return { game: fresh, s };
  };

  it('turn up in Classic and Endless, but never in the first round or a boss fight', () => {
    expect(new Game(1).surprises).toBeNull();
    expect(later(new Game(1), 5).surprises).toBeNull();
    expect(new Game(1, 'medium', 'endless').surprises).not.toBeNull();
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      playBot(seed, 2, false, 'medium', 'classic', {}, (g) => {
        seen += count(g, 'surprise');
        return 0;
      });
    }
    expect(seen).toBeGreaterThan(6);
    expect(seen).toBeLessThanOrEqual(12);
  });

  it('meteors hit whoever stands under them', () => {
    const { game, s } = start('meteors');
    game.player.invuln = 0;
    const g = game.ghosts[0] as Ghost;
    s.meteors = [{ x: game.player.x, y: game.player.y, left: 1 }, { x: g.x, y: g.y, left: 1 }];
    game.step(0);
    expect(game.lastHurt?.how).toBe('meteor');
    expect(g.alive).toBe(false);
  });

  it('extra cores burst when nobody smashes them, and leave the usual ones', () => {
    const { game } = start('rush');
    expect(game.cores.filter((c) => c.extra)).toHaveLength(SURPRISE.rush.cores);
    let burst = 0;
    game.ghosts = [];
    for (let i = 0; i <= SURPRISE.rush.lasts; i++) {
      game.step(0);
      burst += count(game, 'coreBurst');
    }
    expect(burst).toBe(SURPRISE.rush.cores);
    expect(game.cores).toHaveLength(CORE.onScreen);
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
});
