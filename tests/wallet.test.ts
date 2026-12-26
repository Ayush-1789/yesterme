import { describe, expect, it } from 'vitest';
import { LOOKS, creditsFor, heartPrice } from '../src/config/shop';
import { SHIPS, SHIP_IDS } from '../src/config/ships';
import { challengeCode, parseChallenge } from '../src/ui/challenge';
import {
  backupCode, earn, findCombos, parseWallet, pay, readBackup, reward, takeLook, takeShip,
} from '../src/ui/wallet';

const rich = () => earn(parseWallet(null), 1000);

describe('credits', () => {
  it('are one for every 1,000 points you keep', () => {
    expect([999, 1000, 25_700].map(creditsFor)).toEqual([0, 1, 25]);
    expect([2, 8].map(heartPrice)).toEqual([20, 80]);
  });

  it('cannot be overspent', () => {
    expect(pay(rich(), 1001)).toBeNull();
    expect(pay(rich(), 1000)!.credits).toBe(0);
  });
});

describe('the shop', () => {
  it('gives everyone the Dart and sells the rest once', () => {
    expect(parseWallet(null).ships).toEqual(['dart']);
    const bought = takeShip(rich(), 'drifter')!;
    expect([bought.credits, bought.ship]).toEqual([850, 'drifter']);
    expect(takeShip(bought, 'dart')!.credits).toBe(850);
    expect(takeShip(takeShip(bought, 'dart')!, 'drifter')!.credits).toBe(850);
    expect(takeShip(parseWallet(null), 'phantom')).toBeNull();
  });

  it('puts looks on and off, one in each place', () => {
    const jade = takeLook(rich(), 'jade')!;
    const both = takeLook(jade, 'sky')!;
    expect([both.wearing.colour, both.credits, both.looks]).toEqual(['sky', 800, ['jade', 'sky']]);
    expect(takeLook(both, 'sky')!.wearing.colour).toBeUndefined();
  });

  it('never sells what has to be earned', () => {
    expect(takeLook(rich(), 'crown')).toBeNull();
    const { wallet, won } = reward(rich(), { hardWin: true });
    expect([won, wallet.credits]).toEqual([['crown'], 1000]);
    expect(reward(wallet, { hardWin: true }).won).toEqual([]);
    expect(LOOKS.filter((l) => typeof l.price === 'string')).toHaveLength(2);
  });

  it('adds up combos over many runs', () => {
    const w = findCombos(findCombos(parseWallet(null), ['pinball']), ['storm', 'pinball']);
    expect([...w.combos].sort()).toEqual(['pinball', 'storm']);
  });
});

describe('a backup code', () => {
  const code = backupCode(takeLook(takeShip(rich(), 'longshot')!, 'comet')!, { 'yesterme.best': 1234 });

  it('brings everything back, even with line breaks in it', () => {
    const back = readBackup(`  ${code.slice(0, 40)}\n${code.slice(40)} `)!;
    expect(back.wallet).toMatchObject({ credits: 300, ship: 'longshot', wearing: { trail: 'comet' } });
    expect(back.bests).toEqual({ 'yesterme.best': 1234 });
  });

  it('carries the fastest Boss Rush, and old codes without one still work', () => {
    const timed = backupCode(rich(), {}, undefined, undefined, { hard: 9000 });
    expect(readBackup(timed)!.times).toEqual({ hard: 9000 });
    expect(readBackup(code)!.times).toEqual({});
  });

  it('is refused if any of it is missing or changed', () => {
    for (const bad of ['', 'hello', code.slice(0, -1), code.slice(5), code.replace(/.{3}-/, 'abc-')]) expect(readBackup(bad), bad).toBeNull();
  });

  it('cannot smuggle in things that do not exist', () => {
    const odd = parseWallet({ credits: -5, ships: ['ufo'], ship: 'phantom', looks: ['jade', 'x'], wearing: { trail: 'comet', colour: 'jade' }, combos: 7 });
    expect(odd).toEqual({ credits: 0, ships: ['dart'], ship: 'dart', looks: ['jade'], wearing: { colour: 'jade' }, combos: [] });
  });
});

describe('a challenge link', () => {
  const base = { seed: 77, score: 5000, round: 4, difficulty: 'hard' } as const;

  it('carries the ship, and the twist of an Obsession run', () => {
    for (const ship of SHIP_IDS) {
      expect(parseChallenge(challengeCode({ ...base, mode: 'obsession', ship, twist: 'lava' }))).toMatchObject({ ...base, mode: 'obsession', ship, twist: 'lava' });
      expect(parseChallenge(challengeCode({ ...base, mode: 'classic', ship }))).toMatchObject({ mode: 'classic', ship, twist: null });
    }
    expect(SHIPS.dart.price).toBe(0);
  });

  it('is refused without the twist it needs', () => {
    expect(parseChallenge(challengeCode({ ...base, mode: 'obsession' }))).toBeNull();
    expect(parseChallenge(challengeCode({ ...base, mode: 'classic', twist: 'lava' }))).toBeNull();
  });
});
