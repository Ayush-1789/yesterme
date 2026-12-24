import { describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../src/config/balance';
import { autoAim } from '../src/input/autoAim';
import { aimOf, directionOf } from '../src/input/touch';
import { BTN, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge } from '../src/ui/challenge';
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

describe('challenge links', () => {
  it('survive the trip', () => {
    for (const seed of [1, 12345, 0xffffffff]) {
      const c = { seed, score: 12450, round: 7 };
      expect(parseChallenge(challengeCode(c))).toEqual({ ...c, sameRules: true });
    }
    expect(parseChallenge(`abc-100-2-${RULES_VERSION - 1}`)?.sameRules).toBe(false);
  });

  it('ignore anything broken', () => {
    for (const bad of [null, '', 'abc', 'abc-1-2', '0-5-1-6', 'zzzzzzz-1-1-6', 'a-1-0-6', 'a--5-1-6', '<b>-1-1-6', 'a-1-1-6x']) {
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
      expect(parseChallenge(challengeCode({ seed, score: 1, round: 1 }))?.seed).toBe(seed);
    }
    expect(dayName('2026-12-25')).toBe('25 December 2026');
  });
});
