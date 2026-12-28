import { describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../src/config/balance';
import { DIFFICULTY_IDS } from '../src/config/difficulty';
import { MODE_IDS } from '../src/config/modes';
import { ASSIST, aimAssist } from '../src/input/aimAssist';
import { AimThumb } from '../src/input/aimThumb';
import { CONTROLS, OPACITY, SIZE, parseLayout, usualOpacity } from '../src/input/layout';
import { aimOf, directionOf } from '../src/input/touch';
import { BTN, commandAim, packCommand } from '../src/sim/command';
import { Game } from '../src/sim/game';
import { Rng } from '../src/sim/math';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge } from '../src/ui/challenge';
import { SLOW_MOTION, SlowMotion } from '../src/render/slowMotion';
import { bend } from '../src/render/backdrop';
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

  it('steady an aim that is nearly right, and never pick a target', () => {
    const game = new Game(2);
    const { x, y } = game.player;
    const core = (dx: number, dy: number) => ({ x: x + dx, y: y + dy, hp: 4, bornTick: 0, bladeReady: 0 });
    game.cores = [core(200, 0), core(0, -90)];
    expect(aimAssist(game, 0)).toBe(0);
    for (const off of [10, 20, -10]) {
      const left = ((aimAssist(game, off & 1023) + 512) % 1024) - 512;
      expect(Math.abs(left)).toBeLessThan(Math.abs(off));
      expect(Math.sign(left)).toBe(Math.sign(off));
    }
    expect(aimAssist(game, 768 + 10)).toBeLessThan(768 + 10);
    // Further off than that is the player's own business, and so is what is out of reach.
    for (const aim of [ASSIST.cone, 128, 512, 768 - ASSIST.cone]) expect(aimAssist(game, aim)).toBe(aim);
    game.cores = [core(game.player.build.range + 50, 0)];
    expect(aimAssist(game, 10)).toBe(10);
  });

  it('shoot where the thumb is dragged, also the shot after it lets go', () => {
    const thumb = new AimThumb(3);
    thumb.press();
    expect(thumb.read()).toEqual({ down: false, aim: null });
    thumb.drag(200);
    expect(thumb.read()).toEqual({ down: true, aim: 200 });
    thumb.release();
    expect(thumb.read()).toEqual({ down: false, aim: 200 });
    expect(thumb.read()).toEqual({ down: false, aim: null });
    // So quick that no tick saw it.
    thumb.press();
    thumb.drag(700);
    thumb.release();
    expect(thumb.read()).toEqual({ down: true, aim: 700 });
    expect(thumb.read()).toEqual({ down: false, aim: null });
  });

  it('shoot without an aim of their own when tapped or held still', () => {
    const thumb = new AimThumb(3);
    thumb.press();
    thumb.release();
    expect(thumb.read()).toEqual({ down: true, aim: null });
    thumb.press();
    expect([1, 2, 3, 4, 5].map(() => thumb.read().down)).toEqual([false, false, false, true, true]);
    thumb.release();
    expect(thumb.read().down).toBe(false);
  });

  it('are good enough to meet the first quotas with an unsteady thumb', () => {
    let met = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const game = new Game(seed);
      const wobble = new Rng(seed);
      let off = 0;
      while (game.status === 'playing' || (game.status === 'roundOver' && game.round < 3)) {
        if (game.status === 'roundOver') {
          if (game.met) met++;
          game.player.hearts = 3;
          game.nextRound(game.offers[0] ?? null);
        }
        // Up to 10 degrees off, for a quarter of a second at a time.
        if (game.tick % 15 === 0) off = Math.round(wobble.range(-28, 28));
        const cmd = botCommand(game);
        game.step(packCommand(cmd, aimAssist(game, (commandAim(cmd) + off) & 1023)) | (cmd & ~0xffff));
      }
    }
    console.info(`thumbs: ${met} of 24 early quotas met`);
    expect(met).toBeGreaterThan(18);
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
  const good = Object.fromEntries(CONTROLS.map((id, i) => [id, { x: i / 10, y: 0.5, size: 1.2, opacity: 0.5 }]));

  it('comes back as it was', () => {
    expect(parseLayout(JSON.stringify(good))).toEqual(good);
  });

  it('is pulled back on screen and to a usable size', () => {
    const wild = { ...good, fire: { x: 7, y: -2, size: 99, opacity: 9 }, dash: { x: 0, y: 1, size: 0, opacity: 0 } };
    expect(parseLayout(JSON.stringify(wild))).toMatchObject({
      fire: { x: 1, y: 0, size: SIZE.max, opacity: OPACITY.max }, dash: { size: SIZE.min, opacity: OPACITY.min },
    });
  });

  it('falls back to the standard one if anything is missing or broken', () => {
    const { fire: _, ...missing } = good;
    const broken = { ...good, ult: { x: 'left', y: 0.5, size: 1 } };
    // Saved before there was a button to grab with.
    const { grab: __, ...older } = good;
    expect(parseLayout(JSON.stringify(older))).toMatchObject(older);
    // And before you could choose how see-through they are.
    const { fire, ...rest } = good;
    const { opacity: ___, ...plain } = fire!;
    expect(parseLayout(JSON.stringify({ ...rest, fire: plain }))?.fire).toEqual({ ...plain, opacity: usualOpacity('fire') });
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

describe('moments that stop time', () => {
  const run = (slow: SlowMotion, seconds: number) => {
    let passed = 0;
    for (let i = 0; i < Math.round(seconds * 60); i++) passed += slow.pass(1 / 60);
    return passed;
  };

  it('lingers on the end of a boss, and nothing cuts that short', () => {
    const slow = new SlowMotion();
    slow.start('boss');
    slow.start('kill');
    slow.start('hurt');
    expect(slow.now).toBe('boss');
    expect(run(slow, 1)).toBeLessThan(0.2);
    run(slow, 1);
    expect(slow.now).toBeNull();
  });

  it('does not stutter through a chain of ghosts', () => {
    const slow = new SlowMotion();
    slow.start('kill');
    run(slow, 0.15);
    expect(slow.active).toBe(false);
    slow.start('kill');
    expect(slow.active).toBe(false);
    run(slow, 0.4);
    slow.start('kill');
    expect(slow.now).toBe('kill');
    // Losing a heart still counts for more.
    slow.start('hurt');
    expect(slow.now).toBe('hurt');
  });
});

describe('the grid on the floor', () => {
  it('bends away from a wave as it passes, and lies still elsewhere', () => {
    const wave = { x: 600, y: 300, push: 20, age: 0.25, lasts: 1 };
    const crest = bend(600 + 0.25 * 620, 300, [wave]);
    expect(crest.x).toBeCloseTo(600 + 0.25 * 620 + 20 * 0.75);
    expect(crest.y).toBeCloseTo(300);
    expect(bend(1200, 300, [wave])).toEqual({ x: 1200, y: 300, bright: 0 });
    expect(bend(600, 300, [wave])).toEqual({ x: 600, y: 300, bright: 0 });
  });
});
