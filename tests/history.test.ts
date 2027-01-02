import { describe, expect, it } from 'vitest';
import { ARENA_IDS } from '../src/config/arenas';
import { TITAN_IDS } from '../src/config/bosses';
import { DAILY_RULES } from '../src/config/daily';
import { DIFFICULTY_IDS } from '../src/config/difficulty';
import { MODE_IDS } from '../src/config/modes';
import { SHIP_IDS } from '../src/config/ships';
import { TWISTS } from '../src/config/twists';
import { challengeCode, parseChallenge, ruleOn } from '../src/ui/challenge';
import { afterRun, dayNumber, parseRivals, parseStreak, playedOn, rivalOf, rivalText, streakOn } from '../src/ui/history';
import { inFirstPerson } from '../src/ui/summary';
import { backupCode, parseWallet, readBackup } from '../src/ui/wallet';

const none = parseStreak(null);

describe('daily streak', () => {
  it('grows by a day at a time, across months and years', () => {
    let s = none;
    for (const day of ['2026-12-30', '2026-12-31', '2026-12-31', '2027-01-01']) s = playedOn(s, day);
    expect(s).toEqual({ last: '2027-01-01', days: 3, best: 3 });
  });

  it('is still there the next day, and gone the day after', () => {
    const s = playedOn(playedOn(none, '2026-12-25'), '2026-12-26');
    expect(['2026-12-26', '2026-12-27', '2026-12-28'].map((d) => streakOn(s, d))).toEqual([2, 2, 0]);
    expect(playedOn(s, '2026-12-28')).toEqual({ last: '2026-12-28', days: 1, best: 2 });
  });

  it('survives rubbish, and a clock set back', () => {
    for (const bad of [null, 5, 'x', { last: '2026-99-99', days: 4 }, { last: 7, days: 'a' }]) expect(streakOn(parseStreak(bad), '2026-12-26')).toBe(0);
    const s = playedOn(none, '2026-12-26');
    expect(playedOn(s, '2026-12-20')).toEqual(s);
  });
});

describe('rivals', () => {
  it('are the ghosts that got you most, from the second time on', () => {
    let r = afterRun({}, 4, new Map([[4, 1], [2, 3]]));
    expect(rivalOf(r)).toBeNull();
    r = afterRun(r, 4, new Map([[4, 2]]));
    r = afterRun(r, 2, new Map());
    expect(rivalOf(r)).toBe(4);
    expect(rivalText(r)).toBe('Your rival is Ghost 4: it ended 2 runs, and you broke it 3 times.');
    r = afterRun(afterRun(r, 2, new Map()), null, new Map([[99, 1]]));
    expect(r[2]).toEqual({ kills: 2, broken: 3 });
    // A tie: the one you break less.
    expect(rivalOf(afterRun(r, null, new Map([[4, 1]])))).toBe(2);
    expect(parseRivals(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('and the streak travel with the backup code, and old codes still work', () => {
    const streak = playedOn(none, '2026-12-26');
    const rivals = afterRun({}, 3, new Map());
    expect(readBackup(backupCode(parseWallet(null), {}, streak, rivals))).toMatchObject({ streak, rivals });
    expect(readBackup(backupCode(parseWallet(null), {}))).toMatchObject({ streak: none, rivals: {} });
  });
});

describe('daily rule', () => {
  it('is never the same two days in a row, and each has its turn', () => {
    const days = Array.from({ length: 400 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
    const rules = days.map(ruleOn);
    rules.forEach((r, i) => i && expect(r, days[i]).not.toBe(rules[i - 1]));
    const first = days.findIndex((d) => dayNumber(d) % DAILY_RULES.length === 0);
    expect(new Set(rules.slice(first, first + DAILY_RULES.length)).size).toBe(DAILY_RULES.length);
  });
});

describe('challenge links', () => {
  it('no two choices share a name, so a link cannot be read two ways', () => {
    const ids: string[] = [...ARENA_IDS, ...TITAN_IDS, ...DAILY_RULES.map((r) => r.id), ...DIFFICULTY_IDS, ...MODE_IDS, ...SHIP_IDS, ...TWISTS.map((t) => t.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('carry the arena or the daily rule', () => {
    const base = { seed: 77, score: 900, round: 3, difficulty: 'hard', mode: 'classic', ship: SHIP_IDS[1]! } as const;
    for (const arena of ARENA_IDS) expect(parseChallenge(challengeCode({ ...base, arena }))).toMatchObject({ ...base, arena, rule: null });
    for (const { id: rule } of DAILY_RULES) expect(parseChallenge(challengeCode({ ...base, rule }))).toMatchObject({ ...base, arena: null, rule });
    expect(parseChallenge(challengeCode({ ...base, mode: 'endless', arena: 'embers' }))).toBeNull();
    expect(parseChallenge(challengeCode({ ...base, rule: 'double', arena: 'embers' }))).toBeNull();
  });
});

describe('how a run ended, in your own words', () => {
  it('turns every you and your around', () => {
    expect(['You flew into your own fire', 'Your own bullet hit you', 'Ghost 3 shot you', 'You ran out of time'].map(inFirstPerson))
      .toEqual(['I flew into my own fire', 'My own bullet hit me', 'Ghost 3 shot me', 'I ran out of time']);
  });
});
