import { AIM_STEPS } from '../sim/math';
import { BTN, packCommand } from '../sim/command';

const KEYS: Record<string, number> = {
  KeyW: BTN.up, ArrowUp: BTN.up,
  KeyS: BTN.down, ArrowDown: BTN.down,
  KeyA: BTN.left, ArrowLeft: BTN.left,
  KeyD: BTN.right, ArrowRight: BTN.right,
  KeyE: BTN.ultimate, KeyQ: BTN.ultimate,
  Space: BTN.dash, ShiftLeft: BTN.dash, ShiftRight: BTN.dash,
};

/** Turns keyboard and mouse state into one command per tick. */
export class Input {
  /** While false, keys are left alone so menus work with the keyboard. */
  enabled = false;
  private held = new Set<string>();
  /** Taps since the last tick, so a press shorter than a tick still counts. */
  private tapped = 0;
  private mouseX = 0;
  private mouseY = 0;

  constructor(private readonly surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      const button = KEYS[e.code];
      if (!this.enabled || button === undefined) return;
      e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      this.tapped |= button;
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('pointermove', (e) => this.point(e));
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this.point(e);
      const code = e.button === 2 ? 'Mouse2' : 'Mouse0';
      this.held.add(code);
      this.tapped |= code === 'Mouse2' ? BTN.dash : BTN.fire;
    });
    addEventListener('pointerup', (e) => this.held.delete(e.button === 2 ? 'Mouse2' : 'Mouse0'));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.clear());
  }

  clear(): void {
    this.held.clear();
    this.tapped = 0;
  }

  /** Aim is measured from the player's position, given in arena pixels. */
  command(playerX: number, playerY: number, arenaW: number): number {
    let buttons = this.tapped;
    this.tapped = 0;
    for (const code of this.held) {
      // Dash and the ultimate go once per press; everything else repeats while held.
      const b = code === 'Mouse0' ? BTN.fire : (KEYS[code] ?? 0);
      if (b !== BTN.dash && b !== BTN.ultimate) buttons |= b;
    }
    const rect = this.surface.getBoundingClientRect();
    const scale = arenaW / rect.width;
    const dx = (this.mouseX - rect.left) * scale - playerX;
    const dy = (this.mouseY - rect.top) * scale - playerY;
    const aim = Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * AIM_STEPS);
    return packCommand(buttons, aim);
  }

  private point(e: PointerEvent): void {
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
  }
}
