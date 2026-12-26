import type { Game, GameEvent } from '../sim/game';
import { el } from './dom';
import { loadVibration, saveVibration } from './storage';

/** Milliseconds on, off, on... Stronger ones are never cut short by weaker ones. */
interface Buzz {
  strength: number;
  pattern: number[];
}

/** Kept to moments that matter. A phone that buzzes all the time tells you nothing. */
export function buzzFor(e: GameEvent, dead: boolean): Buzz | null {
  switch (e.type) {
    case 'playerHit': return dead
      ? { strength: 5, pattern: [160, 60, 320] }
      : { strength: 4, pattern: [130, 40, 60] };
    case 'quotaMissed': return { strength: dead ? 5 : 4, pattern: dead ? [160, 60, 320] : [90, 70, 130] };
    case 'bossKilled': return { strength: 3, pattern: [50, 40, 50, 40, 200] };
    case 'ultimate': return { strength: 2, pattern: [80] };
    case 'streak': return { strength: 1, pattern: [15] };
    case 'shieldBroken': return e.round === 0 ? { strength: 2, pattern: [50, 30, 25] } : null;
    case 'bossStunned': return { strength: 1, pattern: [60] };
    case 'caughtBullet': return { strength: 1, pattern: [20] };
    case 'thrown': return { strength: 1, pattern: [35] };
    case 'bossPiece':
    case 'ghostKilled': return { strength: 1, pattern: [25] };
    default: return null;
  }
}

/** Android browsers can do this. iPhones do not let web pages vibrate. */
export class Haptics {
  private on = loadVibration();
  private strength = 0;
  private busyUntil = 0;

  constructor() {
    const button = el('vibration');
    el('vibration-row').hidden = !('vibrate' in navigator);
    const sync = () => {
      button.textContent = this.on ? 'On' : 'Off';
      button.setAttribute('aria-pressed', String(this.on));
    };
    button.addEventListener('click', () => {
      this.on = !this.on;
      saveVibration(this.on);
      sync();
      this.play({ strength: 9, pattern: [60] }); // so you feel what you switched on
    });
    sync();
  }

  onEvents(game: Game, events: readonly GameEvent[]): void {
    for (const e of events) {
      const buzz = buzzFor(e, game.status === 'dead');
      if (buzz) this.play(buzz);
    }
  }

  private play({ strength, pattern }: Buzz): void {
    if (!this.on || !('vibrate' in navigator)) return;
    const now = performance.now();
    if (now < this.busyUntil && strength < this.strength) return;
    this.strength = strength;
    this.busyUntil = now + pattern.reduce((a, b) => a + b, 0);
    navigator.vibrate(pattern);
  }
}
