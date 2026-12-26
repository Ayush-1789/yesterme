import { ROUND } from '../config/balance';
import { plural } from './dom';

/** Days in a row on which you finished a daily challenge. */
export interface Streak {
  /** The latest of them, as 2026-12-25, or empty. */
  last: string;
  days: number;
  /** The most you ever had. */
  best: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Days since 1970, without any time zone in it. */
export const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

const count = (v: unknown): number => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(1e6, Math.floor(Number(v))) : 0);

export function parseStreak(raw: unknown): Streak {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const last = typeof s.last === 'string' && DAY.test(s.last) && Number.isFinite(dayNumber(s.last)) ? s.last : '';
  const days = last ? count(s.days) : 0;
  return { last, days, best: Math.max(days, count(s.best)) };
}

/** What is left of it on this day: it breaks once a whole day has gone by. */
export const streakOn = (s: Streak, day: string): number =>
  (s.last && dayNumber(day) - dayNumber(s.last) <= 1 ? s.days : 0);

/** After finishing the challenge of this day. Playing it again changes nothing. */
export function playedOn(s: Streak, day: string): Streak {
  if (s.last && dayNumber(day) <= dayNumber(s.last)) return s;
  const days = streakOn(s, day) + 1;
  return { last: day, days, best: Math.max(s.best, days) };
}

/** By the round it was recorded in: how often a ghost took your last heart, and how often you broke it. */
export type Rivals = Record<number, { kills: number; broken: number }>;

export function parseRivals(raw: unknown): Rivals {
  const rivals: Rivals = {};
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (let round = 1; round < ROUND.final; round++) {
    const one = (r[round] && typeof r[round] === 'object' ? r[round] : {}) as Record<string, unknown>;
    const [kills, broken] = [count(one.kills), count(one.broken)];
    if (kills || broken) rivals[round] = { kills, broken };
  }
  return rivals;
}

/** killer: whoever took your last heart. broken: how often you broke each ghost in this run. */
export function afterRun(r: Rivals, killer: number | null, broken: ReadonlyMap<number, number>): Rivals {
  const next = { ...r };
  const add = (round: number, kills: number, breaks: number) => {
    if (round < 1 || round >= ROUND.final) return;
    const { kills: k, broken: b } = next[round] ?? { kills: 0, broken: 0 };
    next[round] = { kills: k + kills, broken: b + breaks };
  };
  for (const [round, times] of broken) add(round, 0, times);
  if (killer !== null) add(killer, 1, 0);
  return next;
}

/** The ghost that has got you most, once it has done so twice. On a tie, the one you break less. */
export function rivalOf(r: Rivals): number | null {
  const all = Object.entries(r).filter(([, v]) => v.kills >= 2)
    .sort(([, a], [, b]) => b.kills - a.kills || a.broken - b.broken);
  return all.length ? Number(all[0]![0]) : null;
}

export function rivalText(r: Rivals): string | null {
  const round = rivalOf(r);
  if (round === null) return null;
  const { kills, broken } = r[round]!;
  return `Your rival is Ghost ${round}: it ended ${plural(kills, 'run')}, and you broke it ${plural(broken, 'time')}.`;
}
