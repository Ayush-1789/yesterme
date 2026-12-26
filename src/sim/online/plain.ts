import type { UpgradeId } from '../../config/upgrades';

/**
 * The state of an online match is plain data: numbers, strings, arrays and objects. That makes it
 * easy to copy, which happens many times a second. Anything else, such as a finished Track,
 * never changes, so copies share it.
 */
export function copyPlain<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return (typeof value[0] === 'object' ? value.map(copyPlain) : value.slice()) as T;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  const other: Record<string, unknown> = {};
  for (const key in value) other[key] = copyPlain(value[key]);
  return other as T;
}

const number = new Float64Array(1);
const words = new Uint32Array(number.buffer);

/** One number for a whole state, to notice if two phones ever disagree. */
export function hashPlain(value: unknown, h = 0x811c9dc5): number {
  const add = (n: number) => {
    number[0] = n;
    h = Math.imul(h ^ words[0]!, 0x01000193);
    h = Math.imul(h ^ words[1]!, 0x01000193);
  };
  if (typeof value === 'number') add(value);
  else if (typeof value === 'boolean') add(value ? 1 : 0);
  else if (typeof value === 'string') for (let i = 0; i < value.length; i++) add(value.charCodeAt(i));
  else if (value === null || value === undefined) add(-1);
  else if (Array.isArray(value)) {
    add(value.length);
    for (const v of value) h = hashPlain(v, h);
  } else if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    for (const v of Object.values(value)) h = hashPlain(v, h);
  }
  return h >>> 0;
}

/** A piece of somebody's past, tick by tick. Never changes. */
export class Past {
  static readonly WIDTH = 4;
  static readonly FIRE = 1;
  static readonly AWAY = 2;
  private readonly data: Float64Array;

  /** data: x, y, aim and marks, again and again. */
  constructor(data: readonly number[], readonly picks: readonly UpgradeId[]) {
    this.data = Float64Array.from(data);
  }

  get ticks(): number {
    return this.data.length / Past.WIDTH;
  }

  at(tick: number): { x: number; y: number; aim: number; fires: boolean; away: boolean } | null {
    if (tick < 0 || tick >= this.ticks) return null;
    const [x, y, aim, marks] = this.data.subarray(tick * Past.WIDTH, (tick + 1) * Past.WIDTH) as unknown as [number, number, number, number];
    return { x, y, aim, fires: (marks & Past.FIRE) > 0, away: (marks & Past.AWAY) > 0 };
  }
}
