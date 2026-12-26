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
