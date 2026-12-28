import { AIM_STEPS } from '../sim/math';
import { BTN } from '../sim/command';
import { AimThumb } from './aimThumb';
import type { Camera, Point } from '../render/camera';
import { Cover } from '../ui/cover';
import { CONTROLS, usualOpacity, type Control, type Layout } from './layout';

const el = (id: string): HTMLElement => document.getElementById(id)!;

/** How far the stick travels, and how far it must move before it counts. CSS pixels. */
const REACH = 52;
const DEAD_ZONE = 12;
/** Dragging Fire or Grab this far aims. */
const AIM_DRAG = 14;
/** Ticks that Fire waits for a drag before it shoots straight ahead. */
const AIM_WAIT = 8;

/** Right, then clockwise: the same eight directions the keyboard has. */
const DIRECTIONS = [
  BTN.right, BTN.right | BTN.down, BTN.down, BTN.down | BTN.left,
  BTN.left, BTN.left | BTN.up, BTN.up, BTN.up | BTN.right,
];

export const directionOf = (dx: number, dy: number): number =>
  Math.hypot(dx, dy) < DEAD_ZONE
    ? 0
    : DIRECTIONS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8]!;

export const aimOf = (dx: number, dy: number): number =>
  Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * AIM_STEPS) & (AIM_STEPS - 1);

/** One thumb: where it landed and where it is now. */
interface Thumb {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

const isDrag = (t: Thumb | null): boolean => t !== null && Math.hypot(t.dx, t.dy) >= AIM_DRAG;

/**
 * On-screen controls. The left thumb steers from wherever it lands. The right thumb
 * shoots where it is dragged. Held still it shoots the way you fly. Grab aims in the same way.
 */
export class TouchControls {
  active = false;
  /** While the player moves the buttons around, they do nothing else. */
  arranging = false;
  readonly elements: Record<Control, HTMLElement> = {
    stick: el('touch-stick'), fire: el('touch-fire-button'), dash: el('touch-dash'),
    ult: el('touch-ult'), grab: document.getElementById('touch-grab') ?? document.createElement('button'), pause: el('touch-pause'),
  };
  private stickReach = REACH;
  private move: Thumb | null = null;
  private fire: Thumb | null = null;
  private tapped = 0;
  private grab: Thumb | null = null;
  private readonly fireThumb = new AimThumb(AIM_WAIT);
  private readonly grabThumb = new AimThumb(0);
  private lastAim = 0;
  private shown = '';
  private readonly cover = new Cover(() => Object.values(this.elements), true);
  /** After the player has begun or finished moving the buttons around. */
  onArranging = (): void => {};

  constructor(onPause: () => void) {
    this.setActive(matchMedia('(pointer: coarse)').matches);
    // Follow whatever is in use: some laptops have both.
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.setActive(true);
      else if (e.pointerType === 'mouse') this.setActive(false);
    }, { capture: true });

    this.track('touch-move', () => this.stickReach, () => this.move, (t) => {
      this.move = t;
      this.drawStick();
    });
    // The space around the button fires too. The button itself counts wherever it is moved.
    for (const id of ['touch-fire', 'touch-fire-button']) {
      this.track(id, () => REACH, () => this.fire, (t) => {
        this.aimWith(this.fireThumb, this.fire, t);
        this.fire = t;
        this.drawFire();
      });
    }
    this.press(el('touch-dash'), () => { this.tapped |= BTN.dash; });
    this.press(el('touch-ult'), () => { this.tapped |= BTN.ultimate; });
    // Held, unlike the others: letting go is what throws.
    const { grab } = this.elements;
    this.track(grab, () => REACH, () => this.grab, (t) => {
      this.aimWith(this.grabThumb, this.grab, t);
      this.grab = t;
      grab.classList.toggle('down', !!t);
    });
    el('touch-pause').addEventListener('click', onPause);
    el('touch').addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setActive(active: boolean): void {
    if (this.arranging) return;
    if (active !== this.active) this.clear();
    this.active = active;
    document.body.classList.toggle('touch', active);
  }

  setArranging(on: boolean): void {
    this.arranging = on;
    document.body.classList.toggle('arranging', on);
    this.clear();
    this.onArranging();
  }

  /** Null puts everything back where style.css has it. */
  setLayout(layout: Layout | null): void {
    for (const id of CONTROLS) {
      const e = this.elements[id];
      const p = layout?.[id];
      e.classList.toggle('placed', !!p);
      e.style.setProperty('--x', `${(p?.x ?? 0) * 100}%`);
      e.style.setProperty('--y', `${(p?.y ?? 0) * 100}%`);
      e.style.setProperty('--size', String(p?.size ?? 1));
      e.style.setProperty('--solid', String(p?.opacity ?? usualOpacity(id)));
    }
    this.stickReach = REACH * (layout?.stick.size ?? 1);
    // The thumb that steers gets the half of the screen the stick is on.
    el('touch').classList.toggle('swapped', (layout?.stick.x ?? 0) > 0.5);
  }

  dropTaps(): void {
    this.tapped = 0;
    this.fireThumb.dropTap();
    this.grabThumb.dropTap();
  }

  clear(): void {
    this.move = null;
    this.fire = null;
    this.grab = null;
    this.fireThumb.clear();
    this.grabThumb.clear();
    this.elements.grab.classList.remove('down');
    this.tapped = 0;
    this.drawStick();
    this.drawFire();
  }

  /** Buttons and aim for this tick. aimed: whether a thumb points somewhere right now. */
  read(): { buttons: number; aim: number; aimed: boolean } {
    const steer = this.move ? directionOf(this.move.dx, this.move.dy) : 0;
    const fire = this.fireThumb.read();
    const grab = this.grabThumb.read();
    const buttons = this.tapped | steer | (fire.down ? BTN.fire : 0) | (grab.down ? BTN.grab : 0);
    this.tapped = 0;
    const ahead = steer ? (DIRECTIONS.indexOf(steer) * AIM_STEPS) / 8 : this.lastAim;
    this.lastAim = fire.aim ?? grab.aim ?? ahead;
    const aimed = fire.aim !== null ? isDrag(this.fire) : grab.aim !== null && isDrag(this.grab);
    return { buttons, aim: this.lastAim, aimed };
  }

  /** Fills the ultimate button as it charges, and dims dash while it recovers. */
  show(charge: number, dashReady: boolean, grabReady = true, holding = false): void {
    const now = `${charge}|${dashReady}|${grabReady}|${holding}`;
    if (now === this.shown) return;
    this.shown = now;
    el('touch-ult').style.setProperty('--charge', String(charge));
    el('touch-ult').classList.toggle('ready', charge >= 1);
    el('touch-dash').classList.toggle('waiting', !dashReady);
    const { grab } = this.elements;
    grab.classList.toggle('waiting', !grabReady);
    grab.classList.toggle('holding', holding);
    grab.textContent = holding ? 'Throw' : 'Grab';
  }

  /** Fades every control that something in the arena is hiding behind. things: in arena pixels. */
  uncover(things: () => readonly Point[], camera: Camera): void {
    if (this.active) this.cover.update(things, camera);
  }

  private aimWith(thumb: AimThumb, before: Thumb | null, now: Thumb | null): void {
    if (!now) thumb.release();
    else if (!before) thumb.press();
    else if (isDrag(now)) thumb.drag(aimOf(now.dx, now.dy));
  }

  private track(on: string | HTMLElement, reach: () => number, get: () => Thumb | null, set: (t: Thumb | null) => void): void {
    const zone = typeof on === 'string' ? el(on) : on;
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (get()) return;
      zone.setPointerCapture(e.pointerId);
      set({ id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
    });
    zone.addEventListener('pointermove', (e) => {
      const t = get();
      if (t?.id !== e.pointerId) return;
      let { x, y } = t;
      let dx = e.clientX - x;
      let dy = e.clientY - y;
      // Past its reach the stick follows, so turning back always answers at once.
      const over = Math.hypot(dx, dy) / reach();
      if (over > 1) {
        x += dx - dx / over;
        y += dy - dy / over;
        dx /= over;
        dy /= over;
      }
      set({ id: t.id, x, y, dx, dy });
    });
    const end = (e: PointerEvent) => {
      if (get()?.id === e.pointerId) set(null);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private press(button: HTMLElement, action: () => void): void {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // Sliding off it is not letting go.
      button.setPointerCapture(e.pointerId);
      action();
      button.classList.add('down');
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      button.addEventListener(type, () => button.classList.remove('down'));
    }
  }

  private drawStick(): void {
    const base = el('touch-stick');
    const t = this.move;
    base.classList.toggle('held', !!t);
    // Without a thumb it rests at the spot style.css gives it, as a hint.
    base.style.left = t ? `${t.x}px` : '';
    base.style.top = t ? `${t.y}px` : '';
    base.style.setProperty('--dx', `${t?.dx ?? 0}px`);
    base.style.setProperty('--dy', `${t?.dy ?? 0}px`);
  }

  private drawFire(): void {
    const b = el('touch-fire-button');
    const t = this.fire;
    b.classList.toggle('held', !!t);
    b.style.setProperty('--dx', `${(t?.dx ?? 0) * 0.4}px`);
    b.style.setProperty('--dy', `${(t?.dy ?? 0) * 0.4}px`);
  }
}
