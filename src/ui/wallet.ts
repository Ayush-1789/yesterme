import {
  FEATS, LOOKS, isLook, lookOf, type Feat, type LookId, type LookSlot,
} from '../config/shop';
import { FIRST_SHIP, SHIPS, isShip, type ShipId } from '../config/ships';
import { parseRivals, parseStreak, type Rivals, type Streak } from './history';
import { COMBOS, type ComboId } from '../config/upgrades';

/** Everything you own. It lives on this device only. */
export interface Wallet {
  credits: number;
  ships: ShipId[];
  /** The one you fly. */
  ship: ShipId;
  looks: LookId[];
  wearing: Partial<Record<LookSlot, LookId>>;
  /** Every combo you have ever unlocked. */
  combos: ComboId[];
}

/** Takes what makes sense and leaves the rest: storage and backup codes can hold anything. */
export function parseWallet(raw: unknown): Wallet {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const ships = [...new Set([FIRST_SHIP, ...list(w.ships).filter(isShip)])];
  const looks = [...new Set(list(w.looks).filter(isLook))];
  const wearing: Wallet['wearing'] = {};
  for (const id of Object.values(w.wearing && typeof w.wearing === 'object' ? w.wearing : {})) {
    if (isLook(id) && looks.includes(id)) wearing[lookOf(id).slot] = id;
  }
  const credits = Number(w.credits);
  return {
    credits: Number.isFinite(credits) && credits > 0 ? Math.floor(credits) : 0,
    ships, looks, wearing,
    ship: isShip(w.ship) && ships.includes(w.ship) ? w.ship : FIRST_SHIP,
    combos: COMBOS.map((c) => c.id).filter((id) => list(w.combos).includes(id)),
  };
}

export const earn = (w: Wallet, credits: number): Wallet => ({ ...w, credits: w.credits + credits });

/** Null if you cannot afford it. */
export const pay = (w: Wallet, price: number): Wallet | null =>
  (w.credits >= price ? { ...w, credits: w.credits - price } : null);

/** Buys a ship and gets into it, or just gets into one you own. */
export function takeShip(w: Wallet, id: ShipId): Wallet | null {
  if (w.ships.includes(id)) return { ...w, ship: id };
  const paid = pay(w, SHIPS[id].price);
  return paid && { ...paid, ships: [...w.ships, id], ship: id };
}

/** Buys a look and puts it on. One you own goes on, or off if you wear it. */
export function takeLook(w: Wallet, id: LookId): Wallet | null {
  const { slot, price } = lookOf(id);
  if (w.looks.includes(id)) {
    const wearing = { ...w.wearing, [slot]: id };
    if (w.wearing[slot] === id) delete wearing[slot];
    return { ...w, wearing };
  }
  if (typeof price !== 'number') return null;
  const paid = pay(w, price);
  return paid && { ...paid, looks: [...w.looks, id], wearing: { ...w.wearing, [slot]: id } };
}

/** Hands out the looks that only skill can get you, and says which ones are new. */
export function reward(w: Wallet, feats: Partial<Record<Feat, boolean>>): { wallet: Wallet; won: LookId[] } {
  const won = LOOKS
    .filter((l) => typeof l.price === 'string' && l.price in FEATS && feats[l.price] && !w.looks.includes(l.id))
    .map((l) => l.id);
  return { wallet: won.length ? { ...w, looks: [...w.looks, ...won] } : w, won };
}

export const findCombos = (w: Wallet, ids: readonly ComboId[]): Wallet =>
  ({ ...w, combos: COMBOS.map((c) => c.id).filter((id) => w.combos.includes(id) || ids.includes(id)) });

const PREFIX = 'YESTERME1-';

/** Catches a code that was cut off or changed on the way. */
function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

export interface Backup {
  wallet: Wallet;
  /** Best scores, by the name they are stored under. */
  bests: Record<string, unknown>;
  streak: Streak;
  rivals: Rivals;
  /** Fastest Boss Rush on each difficulty, in ticks. */
  times: Record<string, unknown>;
}

/** Everything in one line of plain letters, to keep somewhere safe. */
export function backupCode(
  wallet: Wallet, bests: Record<string, number>, streak?: Streak, rivals?: Rivals, times?: Record<string, number>,
): string {
  const body = btoa(JSON.stringify({ wallet, bests, streak, rivals, times })).replace(/=+$/, '');
  return `${PREFIX}${body}-${checksum(body)}`;
}

/** Null for anything that is not a whole code. */
export function readBackup(code: string): Backup | null {
  const clean = code.replace(/\s+/g, '');
  const cut = clean.lastIndexOf('-');
  if (!clean.startsWith(PREFIX) || cut < PREFIX.length) return null;
  const body = clean.slice(PREFIX.length, cut);
  if (checksum(body) !== clean.slice(cut + 1)) return null;
  try {
    const { wallet, bests, streak, rivals, times } = JSON.parse(atob(body)) as Record<string, unknown>;
    return {
      wallet: parseWallet(wallet),
      bests: (bests && typeof bests === 'object' ? bests : {}) as Record<string, unknown>,
      streak: parseStreak(streak),
      rivals: parseRivals(rivals),
      times: (times && typeof times === 'object' ? times : {}) as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}
