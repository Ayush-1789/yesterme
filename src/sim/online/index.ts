import { think } from './bots';
import { Boss } from './boss';
import type { Fight, Plan } from './fight';
import { Heist } from './heist';
import { Possession } from './possession';

export function createFight(plan: Plan): Fight {
  switch (plan.mode) {
    case 'possession': return new Possession(plan);
    case 'heist': return new Heist(plan);
    case 'boss': return new Boss(plan);
  }
}

/** One tick. The computer players make up their minds first. */
export function advance(f: Fight, commands: readonly number[]): void {
  f.step(commands.map((cmd, seat) => {
    const mind = f.minds[seat];
    return mind ? think(f, seat, mind) : cmd;
  }));
}
