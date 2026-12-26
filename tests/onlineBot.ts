import { advance, createFight } from '../src/sim/online';
import { think } from '../src/sim/online/bots';
import type { Fight, Plan } from '../src/sim/online/fight';
import { createMind, type Mind } from '../src/sim/online/mind';

/** A plain match between people. */
export const planOf = (mode: Plan['mode'], sides: readonly number[], more: Partial<Plan> = {}): Plan => ({
  mode, sides, seed: 1, attacks: ['laser', 'hole', 'summon'], ships: sides.map(() => 'dart'), arena: null, bots: sides.map(() => false), ...more,
});

/** The game's own computer player, in the place of a person. */
export class Bot {
  private readonly mind: Mind;

  constructor(readonly seat: number, seed: number) {
    this.mind = createMind(seed * 31 + seat);
  }

  command(f: Fight): number {
    return think(f, this.seat, this.mind);
  }
}

/** Computer players play a whole match. watch: sees every tick. */
export function playMatch(plan: Plan, watch: (f: Fight) => void = () => {}, most = 60 * 60 * 12): Fight {
  const f = createFight({ ...plan, bots: plan.sides.map(() => true) });
  while (f.phase !== 'over' && f.tick < most) {
    advance(f, plan.sides.map(() => 0));
    watch(f);
  }
  return f;
}
