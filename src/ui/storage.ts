import type { FireKey } from '../input/input';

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

export interface Settings {
  /** 0 to 1. */
  volume: number;
  muted: boolean;
}

export function loadSettings(): Settings {
  const stored = read('volume');
  const volume = stored === null ? 0.7 : Number(stored);
  return {
    volume: volume >= 0 && volume <= 1 ? volume : 0.7,
    muted: read('muted') === '1',
  };
}

export function saveSettings(s: Settings): void {
  write('volume', String(s.volume));
  write('muted', s.muted ? '1' : '0');
}
