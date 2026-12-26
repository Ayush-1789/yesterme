import { AIM_STEPS } from '../sim/math';
import { BTN, packCommand } from '../sim/command';
import type { TouchControls } from './touch';

const KEYS: Record<string, number> = {
  KeyW: BTN.up, ArrowUp: BTN.up,
  KeyS: BTN.down, ArrowDown: BTN.down,
  KeyA: BTN.left, ArrowLeft: BTN.left,
  KeyD: BTN.right, ArrowRight: BTN.right,
  KeyE: BTN.ultimate, KeyQ: BTN.ultimate,
  KeyF: BTN.grab,
  Space: BTN.dash, ShiftLeft: BTN.dash, ShiftRight: BTN.dash,
};

export interface FireKey {
  /** Physical key, as in KeyboardEvent.code. */
  code: string;
  /** What to call it on screen. */
  label: string;
}

/** Letting go of the fire key sooner than this counts as a tap. */
const TAP_MS = 220;

/** Turns keyboard, mouse and touch state into one command per tick. */
export class Input {
  /** While false, keys are left alone so menus work with the keyboard. */
  enabled = false;
  /** Shoots without holding anything. Tapping the fire key turns it on and off. */
  autoFire = false;
  /** Whether this game lets you catch bullets. Online it does not. */
  grabs = false;
  private fireKey: FireKey | null = null;
  private fireKeyDownAt = 0;
  private held = new Set<string>();
  /** Taps since the last tick, so a press shorter than a tick still counts. */
  private tapped = 0;
  private mouseX = 0;
  private mouseY = 0;

  constructor(private readonly surface: HTMLElement, private readonly touch: TouchControls) {
    addEventListener('keydown', (e) => {
      const button = this.buttonFor(e.code);
      if (!this.enabled || button === undefined) return;
      e.preventDefault();
      if (e.repeat) return;
      this.touch.setActive(false);
      this.held.add(e.code);
      this.tapped |= button;
      if (button === BTN.fire) this.fireKeyDownAt = e.timeStamp;
    });
    addEventListener('keyup', (e) => {
      // Not held means a pause or round end came in between: that is not a tap.
      const wasHeld = this.held.delete(e.code);
      if (e.code === this.fireKey?.code && wasHeld && e.timeStamp - this.fireKeyDownAt < TAP_MS) {
        this.autoFire = !this.autoFire;
      }
    });
    addEventListener('pointermove', (e) => this.point(e));
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.pointerType === 'touch') return;
      this.point(e);
      const code = e.button === 2 ? 'Mouse2' : 'Mouse0';
      this.held.add(code);
      this.tapped |= code === 'Mouse2' ? BTN.dash : BTN.fire;
    });
    addEventListener('pointerup', (e) => this.held.delete(e.button === 2 ? 'Mouse2' : 'Mouse0'));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.clear());
  }

  /** An optional key that shoots, besides the mouse button. */
  setFireKey(key: FireKey | null): void {
    this.fireKey = key;
    this.autoFire = false;
    this.clear();
  }

  private buttonFor(code: string): number | undefined {
    const b = code === this.fireKey?.code ? BTN.fire : KEYS[code];
    return b === BTN.grab && !this.grabs ? undefined : b;
  }

  clear(): void {
    this.held.clear();
    this.tapped = 0;
    this.touch.clear();
  }

  /** Forgets taps not acted on yet, but not what is still held down. */
  dropTaps(): void {
    this.tapped = 0;
    this.touch.dropTaps();
  }

  /**
   * Aim is measured from the player's position, given in arena pixels. assist may
   * steady the aim of a thumb that is dragged. Without a drag, shots go exactly where the ship faces.
   */
  command(playerX: number, playerY: number, arenaW: number, assist: (aim: number) => number): number {
    if (this.touch.active) {
      const { buttons, aim, aimed } = this.touch.read();
      return packCommand(buttons, aimed ? assist(aim) : aim);
    }
    let buttons = this.tapped | (this.autoFire ? BTN.fire : 0);
    this.tapped = 0;
    for (const code of this.held) {
      // Dash and the ultimate go once per press; everything else repeats while held.
      const b = code === 'Mouse0' ? BTN.fire : (this.buttonFor(code) ?? 0);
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
    if (e.pointerType === 'touch') return;
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
  }
}
