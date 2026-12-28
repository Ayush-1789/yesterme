import { CONTROLS, OPACITY, SIZE, tidy, usualOpacity, type Control, type Layout } from '../input/layout';
import type { TouchControls } from '../input/touch';
import { el } from './dom';
import { loadLayout, saveLayout } from './storage';

const NAMES: Record<Control, string> = {
  stick: 'Move stick', fire: 'Fire', dash: 'Dash', ult: 'Ultimate', grab: 'Grab', pause: 'Pause',
};

/** Lets the player drag the touch controls around, resize them and choose how see-through they are. Saves as it goes. */
export function bindArrange(touch: TouchControls): void {
  let layout: Layout | null = loadLayout();
  let chosen: Control = 'fire';
  let drag: { id: number; dx: number; dy: number } | null = null;
  touch.setLayout(layout);

  const box = (id: Control) => touch.elements[id].getBoundingClientRect();
  const centre = (id: Control) => {
    const r = box(id);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  /** The standard layout as numbers, read off the screen. The first change starts from it. */
  const measured = (): Layout => Object.fromEntries(CONTROLS.map((id) => {
    const c = centre(id);
    return [id, tidy({ x: c.x / innerWidth, y: c.y / innerHeight, size: 1, opacity: usualOpacity(id) })];
  })) as Layout;

  const show = () => {
    for (const id of CONTROLS) touch.elements[id].classList.toggle('chosen', id === chosen);
    const size = layout?.[chosen].size ?? 1;
    const opacity = layout?.[chosen].opacity ?? usualOpacity(chosen);
    el('arrange-name').textContent = NAMES[chosen];
    el('arrange-size').textContent = `Size ${Math.round(size * 100)}%`;
    el('arrange-opacity').textContent = `Opacity ${Math.round(opacity * 100)}%`;
    el<HTMLButtonElement>('arrange-fainter').disabled = opacity <= OPACITY.min;
    el<HTMLButtonElement>('arrange-darker').disabled = opacity >= OPACITY.max;
    el<HTMLButtonElement>('arrange-smaller').disabled = size <= SIZE.min;
    el<HTMLButtonElement>('arrange-bigger').disabled = size >= SIZE.max;
    el<HTMLButtonElement>('arrange-reset').disabled = !layout;
    // Out of the way of whatever is being moved.
    el('arrange').classList.toggle('low', centre(chosen).y < innerHeight / 2);
  };
  const apply = (next: Layout | null) => {
    layout = next;
    touch.setLayout(layout);
    show();
  };
  const change = (part: { x?: number; y?: number; size?: number; opacity?: number }) => {
    const from = layout ?? measured();
    apply({ ...from, [chosen]: tidy({ ...from[chosen], ...part }) });
  };
  const resize = (by: number) => {
    change({ size: (layout?.[chosen].size ?? 1) + by });
    saveLayout(layout);
  };

  const shade = (by: number) => {
    change({ opacity: (layout?.[chosen].opacity ?? usualOpacity(chosen)) + by });
    saveLayout(layout);
  };

  // Caught on the way down, so that nothing here also steers or shoots.
  const area = el('touch');
  area.addEventListener('pointerdown', (e) => {
    if (!touch.arranging) return;
    e.preventDefault();
    e.stopPropagation();
    const hit = CONTROLS.find((id) => touch.elements[id].contains(e.target as Node));
    if (!hit || drag) return;
    chosen = hit;
    const c = centre(hit);
    drag = { id: e.pointerId, dx: c.x - e.clientX, dy: c.y - e.clientY };
    area.setPointerCapture(e.pointerId);
    show();
  }, { capture: true });
  area.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    // Kept fully on screen, so nothing can be dragged out of reach.
    const { width, height } = box(chosen);
    const inside = (v: number, half: number, full: number) => Math.min(full - half, Math.max(half, v));
    change({
      x: inside(e.clientX + drag.dx, width / 2, innerWidth) / innerWidth,
      y: inside(e.clientY + drag.dy, height / 2, innerHeight) / innerHeight,
    });
  });
  const drop = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    saveLayout(layout);
  };
  area.addEventListener('pointerup', drop);
  area.addEventListener('pointercancel', drop);

  // Acts when the finger lifts: Chrome can leave out the click right after a drag.
  const press = (id: string, action: () => void) => {
    const button = el<HTMLButtonElement>(id);
    button.addEventListener('pointerup', () => !button.disabled && action());
    button.addEventListener('click', (e) => e.detail === 0 && action()); // from a keyboard
  };
  // And no click may follow, or it could land on the menu once this is closed.
  el('arrange').addEventListener('touchend', (e) => e.preventDefault());
  press('arrange-smaller', () => resize(-SIZE.step));
  press('arrange-bigger', () => resize(SIZE.step));
  press('arrange-fainter', () => shade(-OPACITY.step));
  press('arrange-darker', () => shade(OPACITY.step));
  press('arrange-reset', () => {
    apply(null);
    saveLayout(null);
  });
  press('arrange-done', () => touch.setArranging(false));
  el('arrange-open').addEventListener('click', () => {
    touch.setArranging(true);
    show();
  });
}
