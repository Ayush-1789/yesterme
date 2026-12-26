/** What a computer player remembers from one tick to the next. How it plays is in bots.ts. */
export interface Mind {
  dice: number;
  /** Which way round it circles, and how far off it aims. */
  way: number;
  off: number;
  buttons: number;
  aim: number;
}

export const createMind = (seed: number): Mind => ({ dice: seed >>> 0, way: 1, off: 0, buttons: 0, aim: 0 });
