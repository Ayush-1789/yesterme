import type { FireKey } from '../input/input';
import { parseLayout, type Layout } from '../input/layout';

/** Storage can be blocked, for example inside an embedded page. The game must still run. */
function read(key: string): string | null {
  try {
    // The game was first called Outlive Yourself: keep what was saved under that name.
    return localStorage.getItem(`yesterme.${key}`) ?? localStorage.getItem(`outlive.${key}`);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(`yesterme.${key}`, value);
  } catch {
    // Nothing to do: it just will not be remembered.
  }
}

export const loadBest = (): number => Number(read('best')) || 0;
export const saveBest = (score: number): void => write('best', String(score));

export const loadTaught = (): boolean => read('taught') === '1';
export const saveTaught = (): void => write('taught', '1');

export function loadFireKey(): FireKey | null {
  try {
    const key = JSON.parse(read('fireKey') ?? 'null') as Partial<FireKey> | null;
    return key && typeof key.code === 'string' && typeof key.label === 'string'
      ? { code: key.code, label: key.label }
      : null;
  } catch {
    return null;
  }
}
export const saveFireKey = (key: FireKey | null): void => write('fireKey', JSON.stringify(key));

export const loadLayout = (): Layout | null => parseLayout(read('layout'));
export const saveLayout = (layout: Layout | null): void => write('layout', JSON.stringify(layout));

export const loadShake = (): boolean => read('shake') !== '0';
export const saveShake = (on: boolean): void => write('shake', on ? '1' : '0');

export const loadVibration = (): boolean => read('vibration') !== '0';
export const saveVibration = (on: boolean): void => write('vibration', on ? '1' : '0');

/** How you did in one day's challenge. */
export interface Daily {
  day: string;
  best: number;
  tries: number;
}

export function loadDaily(day: string): Daily {
  try {
    const d = JSON.parse(read('daily') ?? 'null') as Partial<Daily> | null;
    if (d?.day === day && Number.isFinite(d.best) && Number.isFinite(d.tries)) {
      return { day, best: d.best!, tries: d.tries! };
    }
  } catch {
    // Unreadable: start the day afresh.
  }
  return { day, best: 0, tries: 0 };
}
export const saveDaily = (daily: Daily): void => write('daily', JSON.stringify(daily));

export interface Settings {
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  music: boolean;
}

export function loadSettings(): Settings {
  const stored = read('volume');
  const volume = stored === null ? 0.7 : Number(stored);
  return {
    volume: volume >= 0 && volume <= 1 ? volume : 0.7,
    muted: read('muted') === '1',
    music: read('music') !== '0',
  };
}

export function saveSettings(s: Settings): void {
  write('volume', String(s.volume));
  write('muted', s.muted ? '1' : '0');
  write('music', s.music ? '1' : '0');
}
