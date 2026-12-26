import { describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../src/config/balance';
import { DIFFICULTY_IDS } from '../src/config/difficulty';
import { MODE_IDS } from '../src/config/modes';
import { autoAim } from '../src/input/autoAim';
import { CONTROLS, SIZE, parseLayout } from '../src/input/layout';
import { aimOf, directionOf } from '../src/input/touch';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge } from '../src/ui/challenge';
import { SLOW_MOTION, SlowMotion } from '../src/render/slowMotion';
import { buzzFor } from '../src/ui/haptics';
import { botCommand } from './bot';

describe('touch controls', () => {
  it('turn the stick into the eight directions of the keyboard', () => {
    expect(directionOf(3, -4)).toBe(0);
    expect(directionOf(40, 3)).toBe(BTN.right);
    expect(directionOf(-40, 3)).toBe(BTN.left);
    expect(directionOf(-40, -3)).toBe(BTN.left);
    expect(directionOf(2, 40)).toBe(BTN.down);
    expect(directionOf(2, -40)).toBe(BTN.up);
    expect(directionOf(30, -30)).toBe(BTN.up | BTN.right);
    expect(directionOf(-30, 30)).toBe(BTN.down | BTN.left);
    expect([aimOf(1, 0), aimOf(0, 1), aimOf(-1, 0), aimOf(0, -1)]).toEqual([0, 256, 512, 768]);
  });

  it('aim by themselves at the nearest target, and at nothing when there is none', () => {
    const game = new Game(2);
    const { x, y } = game.player;
    const core = (dx: number, dy: number) => ({ x: x + dx, y: y + dy, hp: 4, bornTick: 0, bladeReady: 0 });
    game.cores = [core(200, 0), core(0, -90)];
    expect(autoAim(game)).toBe(768);
    game.cores = [];
    expect(autoAim(game)).toBeNull();
  });

  it('are good enough to meet the first quotas', () => {
    let met = 0;
    let kills = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const game = new Game(seed);
      while (game.status === 'playing' || (game.status === 'roundOver' && game.round < 3)) {
        if (game.status === 'roundOver') {
          if (game.met) met++;
          game.player.hearts = 3;
          game.nextRound(game.offers[0] ?? null);
        }
        const moves = botCommand(game) & ~(1023 << 6);
        game.step(packCommand(moves, autoAim(game) ?? 0));
      }
      kills += game.stats.ghosts;
    }
    console.info(`auto-aim: ${met} of 24 early quotas met, ${kills} ghosts killed in 12 runs`);
    expect(met).toBeGreaterThan(18);
    expect(kills).toBeGreaterThan(12);
  });
});

describe('losing a heart', () => {
  it('slows time at once, then lets it recover smoothly', () => {
    const slow = new SlowMotion();
    expect(slow.pass(0.01)).toBe(0.01);
    slow.start();
    const speeds: number[] = [];
    while (slow.active) speeds.push(slow.pass(1 / 60) * 60);
    expect(speeds[0]).toBeCloseTo(SLOW_MOTION.speed);
    expect(speeds.at(-1)).toBeGreaterThan(0.85);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeGreaterThanOrEqual(speeds[i - 1]!);
    expect(speeds.length / 60).toBeCloseTo(SLOW_MOTION.hold + SLOW_MOTION.recover, 1);
    expect(slow.pass(0.01)).toBe(0.01);
  });

  it('buzzes harder than anything else, and hardest when it was the last one', () => {
    const at = { x: 0, y: 0 };
    const hit = buzzFor({ type: 'playerHit', ...at }, false)!;
    const last = buzzFor({ type: 'playerHit', ...at }, true)!;
    const kill = buzzFor({ type: 'ghostKilled', ...at, round: 1, worth: 3 }, false)!;
    expect(last.strength).toBeGreaterThan(hit.strength);
    expect(hit.strength).toBeGreaterThan(kill.strength);
    expect(buzzFor({ type: 'quotaMissed' }, false)).not.toBeNull();
    expect(buzzFor({ type: 'coreHit', ...at }, false)).toBeNull();
    // A ghost's shield breaking is not yours breaking.
    expect(buzzFor({ type: 'shieldBroken', ...at, round: 3 }, false)).toBeNull();
  });
});

describe('a saved button layout', () => {
  const good = Object.fromEntries(CONTROLS.map((id, i) => [id, { x: i / 10, y: 0.5, size: 1.2 }]));

  it('comes back as it was', () => {
    expect(parseLayout(JSON.stringify(good))).toEqual(good);
  });

  it('is pulled back on screen and to a usable size', () => {
    const wild = { ...good, fire: { x: 7, y: -2, size: 99 }, dash: { x: 0, y: 1, size: 0 } };
    expect(parseLayout(JSON.stringify(wild))).toMatchObject({
      fire: { x: 1, y: 0, size: SIZE.max }, dash: { size: SIZE.min },
    });
  });

  it('falls back to the standard one if anything is missing or broken', () => {
    const { fire: _, ...missing } = good;
    const broken = { ...good, ult: { x: 'left', y: 0.5, size: 1 } };
    // Saved before there was a button to grab with.
    const { grab: __, ...older } = good;
    expect(parseLayout(JSON.stringify(older))).toMatchObject(older);
    for (const text of [null, '', 'null', '{', '[]', '7', JSON.stringify(missing), JSON.stringify(broken)]) {
      expect(parseLayout(text), String(text)).toBeNull();
    }
  });
});

describe('challenge links', () => {
  it('survive the trip', () => {
    for (const seed of [1, 12345, 0xffffffff]) {
      for (const difficulty of DIFFICULTY_IDS) {
        for (const mode of MODE_IDS) {
          const twist = mode === 'obsession' ? 'echo' as const : null;
          const c = { seed, score: 12450, round: 7, difficulty, mode, ship: 'dart' as const, twist };
          expect(parseChallenge(challengeCode(c))).toEqual({ arena: null, rule: null, weapon: 'blaster', ...c, sameRules: true });
        }
      }
    }
    expect(parseChallenge(`abc-100-2-${RULES_VERSION - 1}`)?.sameRules).toBe(false);
  });

  it('from before there were difficulties are on medium', () => {
    expect(parseChallenge('abc-100-2-6')).toMatchObject({ difficulty: 'medium', mode: 'classic' });
  });

  it('ignore anything broken', () => {
    for (const bad of [null, '', 'abc', 'abc-1-2', '0-5-1-6', 'zzzzzzz-1-1-6', 'a-1-0-6', 'a--5-1-6', '<b>-1-1-6', 'a-1-1-6x', 'a-1-1-6-brutal', 'a-1-1-6-', 'a-1-1-6-hard-easy', 'a-1-1-6-twist-endless']) {
      expect(parseChallenge(bad), String(bad)).toBeNull();
    }
  });
});

describe('the daily challenge', () => {
  it('is one seed per day, different every day', () => {
    const days = Array.from({ length: 400 }, (_, i) => dayOf(new Date(2026, 0, 1 + i, 23, 59)));
    expect(days[0]).toBe('2026-01-01');
    expect(new Set(days).size).toBe(400);
    expect(new Set(days.map(dailySeed)).size).toBe(400);
    expect(dailySeed('2026-12-25')).toBe(dailySeed('2026-12-25'));
    // Its link has to survive too, whatever the day.
    for (const d of days) {
      const seed = dailySeed(d);
      expect(parseChallenge(challengeCode({ seed, score: 1, round: 1, difficulty: 'medium', mode: 'classic' }))?.seed).toBe(seed);
    }
    expect(dayName('2026-12-25')).toBe('25 December 2026');
  });
});
