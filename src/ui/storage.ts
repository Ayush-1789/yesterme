import { ARENA_IDS, isArena, type ArenaId } from '../config/arenas';
import { DIFFICULTY_IDS, isDifficulty, type DifficultyId } from '../config/difficulty';
import { THREATS, type Threat } from '../config/enemies';
import { MODE_IDS, isMode, type ModeId } from '../config/modes';
import { FIRST_ATTACKS, areAttacks, type ExtraAttackId } from '../config/online';
import { TWISTS, isTwist, type TwistId } from '../config/twists';
import { FIRST_WEAPON, isWeapon, type WeaponId } from '../config/weapons';
import type { FireKey } from '../input/input';
import { parseLayout, type Layout } from '../input/layout';
import { parseRivals, parseStreak, type Rivals, type Streak } from './history';
import { parseWallet, type Wallet } from './wallet';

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

/** Classic on medium keeps the old name: every score from before there was a choice was played on it. */
const bestKey = (d: DifficultyId, m: ModeId, kind: RunKind | null): string =>
  ['best', ...(m === 'classic' ? [] : [m]), ...(kind ? [kind] : []), ...(d === 'medium' ? [] : [d])].join('.');
/** What a run is about: the twist of an Obsession, or the arena Classic is played in. */
export type RunKind = TwistId | ArenaId;
/** Obsession keeps one for each twist, and Classic for each arena. */
export const loadBest = (d: DifficultyId, m: ModeId, kind: RunKind | null = null): number =>
  Number(read(bestKey(d, m, kind))) || 0;
export const saveBest = (d: DifficultyId, m: ModeId, kind: RunKind | null, score: number): void =>
  write(bestKey(d, m, kind), String(score));
const kindsOf = (m: ModeId): (RunKind | null)[] =>
  (m === 'obsession' ? TWISTS.map((t) => t.id) : m === 'classic' ? [null, ...ARENA_IDS] : [null]);
/** On any difficulty. */
export const loadKindBest = (m: ModeId, kind: RunKind | null): number =>
  Math.max(...DIFFICULTY_IDS.map((d) => loadBest(d, m, kind)));
export const loadModeBest = (m: ModeId): number => Math.max(...kindsOf(m).map((k) => loadKindBest(m, k)));

/** Every best score by the name it is stored under, for the backup code. */
const bestKeys = (): string[] =>
  MODE_IDS.flatMap((m) => kindsOf(m).flatMap((k) => DIFFICULTY_IDS.map((d) => bestKey(d, m, k))));
export const loadAllBests = (): Record<string, number> =>
  Object.fromEntries(bestKeys().map((k) => [k, Number(read(k)) || 0]).filter(([, score]) => score));
/** Never lowers one. */
export function mergeBests(bests: Record<string, unknown>): void {
  for (const key of bestKeys()) {
    const score = Number(bests[key]);
    if (Number.isFinite(score) && score > (Number(read(key)) || 0)) write(key, String(Math.floor(score)));
  }
}
/** The fastest you ever beat Boss Rush, in ticks, or 0. */
export const loadTime = (d: DifficultyId): number => Number(read(`time.rush.${d}`)) || 0;
/** Keeps the faster one. */
export function saveTime(d: DifficultyId, ticks: number): void {
  const best = loadTime(d);
  if (ticks > 0 && (!best || ticks < best)) write(`time.rush.${d}`, String(ticks));
}
export const loadAllTimes = (): Record<string, number> =>
  Object.fromEntries(DIFFICULTY_IDS.map((d) => [d, loadTime(d)]).filter(([, ticks]) => ticks));
export function mergeTimes(times: Record<string, unknown>): void {
  for (const d of DIFFICULTY_IDS) {
    const ticks = Math.floor(Number(times[d]));
    if (Number.isFinite(ticks)) saveTime(d, ticks);
  }
}
export const hasPlayed = (): boolean => MODE_IDS.some((m) => loadModeBest(m) > 0) || loadStreak().days > 0;

/** The difficulty chosen last. */
export function loadDifficulty(): DifficultyId {
  const saved = read('difficulty');
  return isDifficulty(saved) ? saved : 'medium';
}
export const saveDifficulty = (d: DifficultyId): void => write('difficulty', d);

export function loadMode(): ModeId {
  const saved = read('mode');
  return isMode(saved) ? saved : 'classic';
}
export const saveMode = (m: ModeId): void => write('mode', m);

/** The one your last Obsession run was about. */
export function loadTwist(): TwistId {
  const saved = read('twist');
  return isTwist(saved) ? saved : 'blackout';
}
export const saveTwist = (t: TwistId): void => write('twist', t);

/** Where you last played Classic. */
export function loadArena(): ArenaId | null {
  const saved = read('arena');
  return isArena(saved) ? saved : null;
}
export const saveArena = (a: ArenaId | null): void => write('arena', a ?? '');

/** What you last shot with. */
export function loadWeapon(): WeaponId {
  const saved = read('weapon');
  return isWeapon(saved) ? saved : FIRST_WEAPON;
}
export const saveWeapon = (w: WeaponId): void => write('weapon', w);

/** Whether you have ever caught a bullet. Until then you are told how. */
export const loadGrabbed = (): boolean => read('grabbed') === '1';
export const saveGrabbed = (): void => write('grabbed', '1');

/** Whom you have played against in a mode. */
export function loadMet(m: ModeId): Set<Threat> {
  const saved = (read(`met.${m}`) ?? '').split(',');
  return new Set(THREATS.filter((id) => saved.includes(id)));
}
export const saveMet = (m: ModeId, met: ReadonlySet<Threat>): void => write(`met.${m}`, [...met].join());

export function loadWallet(): Wallet {
  try {
    return parseWallet(JSON.parse(read('wallet') ?? 'null'));
  } catch {
    return parseWallet(null);
  }
}
export const saveWallet = (w: Wallet): void => write('wallet', JSON.stringify(w));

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

/** Whether an iPhone has been told about the Home Screen. */
export const loadFullscreenTip = (): boolean => read('fullscreenTip') === '1';
export const saveFullscreenTip = (): void => write('fullscreenTip', '1');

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

function readJson(key: string): unknown {
  try {
    return JSON.parse(read(key) ?? 'null');
  } catch {
    return null;
  }
}
export const loadStreak = (): Streak => parseStreak(readJson('streak'));
export const saveStreak = (s: Streak): void => write('streak', JSON.stringify(s));
export const loadRivals = (): Rivals => parseRivals(readJson('rivals'));
export const saveRivals = (r: Rivals): void => write('rivals', JSON.stringify(r));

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

/** What friends see above your ship. */
export const MOST_NAME = 12;
export const tidyName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, MOST_NAME);
export const loadName = (): string => tidyName(read('name') ?? '');
export const saveName = (name: string): void => write('name', name);
export const loadAttacks = (): ExtraAttackId[] => {
  const ids = (read('attacks') ?? '').split(',');
  return areAttacks(ids) ? ids : [...FIRST_ATTACKS];
};
export const saveAttacks = (ids: readonly ExtraAttackId[]): void => write('attacks', ids.join(','));
