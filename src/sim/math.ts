/**
 * Deterministic maths. Only + - * / and Math.imul are used here: they give the
 * same bits in every browser, which Math.sin and friends do not promise.
 */
export const AIM_STEPS = 1024;

const TAU = 6.283185307179586;

function buildSin(): Float64Array {
  const table = new Float64Array(AIM_STEPS);
  const quarter = AIM_STEPS / 4;
  for (let i = 0; i <= quarter; i++) {
    const x = (i * TAU) / AIM_STEPS;
    let term = x;
    let sum = x;
    for (let n = 1; n < 14; n++) {
      term = (-term * x * x) / (2 * n * (2 * n + 1));
      sum += term;
    }
    table[i] = sum;
    table[2 * quarter - i] = sum;
    table[(2 * quarter + i) % AIM_STEPS] = -sum;
    table[(4 * quarter - i) % AIM_STEPS] = -sum;
  }
  table[0] = 0;
  table[2 * quarter] = 0;
  return table;
}

const SIN = buildSin();

export const sinAim = (aim: number): number => SIN[aim & (AIM_STEPS - 1)]!;
export const cosAim = (aim: number): number => SIN[(aim + AIM_STEPS / 4) & (AIM_STEPS - 1)]!;

/** The aim step that points along (dx, dy), found by search because Math.atan2 is not exact. */
export function aimAlong(dx: number, dy: number): number {
  const quarter = AIM_STEPS / 4;
  let lo = quarter * (dy >= 0 ? (dx > 0 ? 0 : 1) : dx < 0 ? 2 : 3);
  let hi = lo + quarter;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (cosAim(mid) * dy - sinAim(mid) * dx >= 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Turns from one aim towards another, the short way round, by at most max steps. */
export function turnAim(from: number, to: number, max: number): number {
  const half = AIM_STEPS / 2;
  const diff = ((to - from + half) & (AIM_STEPS - 1)) - half;
  return (from + clamp(diff, -max, max)) & (AIM_STEPS - 1);
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const dist2 = (ax: number, ay: number, bx: number, by: number): number =>
  (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

export const touching = (
  ax: number, ay: number, ar: number,
  bx: number, by: number, br: number,
): boolean => dist2(ax, ay, bx, by) < (ar + br) * (ar + br);

/** Square root by Newton's method, because the built-in one is not promised to be the same everywhere. Good for distances. */
export function root(n: number): number {
  if (n <= 0) return 0;
  let r = 64;
  for (let i = 0; i < 18; i++) r = (r + n / r) / 2;
  return r;
}

/** How far apart two of them are, -512 to 511. */
export const aimOff = (from: number, to: number): number =>
  ((to - from + AIM_STEPS * 1.5) & (AIM_STEPS - 1)) - AIM_STEPS / 2;

/** A separate, repeatable seed for one purpose in one round. */
export function streamSeed(seed: number, round: number, purpose: number): number {
  let h = (seed ^ Math.imul(round, 0x9e3779b1) ^ Math.imul(purpose, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

/** mulberry32. State is a single uint32, so it is trivial to store and hash. */
export class Rng {
  state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + this.next() * (hi - lo);
  }
}
