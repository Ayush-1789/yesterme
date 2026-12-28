/** Where the player put the touch controls, and how big. */
export const CONTROLS = ['stick', 'fire', 'dash', 'ult', 'grab', 'pause'] as const;
export type Control = (typeof CONTROLS)[number];

export interface Placement {
  /** Centre, as a share of the screen from 0 to 1, so it suits any phone. */
  x: number;
  y: number;
  /** 1 is the normal size. */
  size: number;
  /** From nearly invisible to solid, 1. */
  opacity: number;
}
export type Layout = Record<Control, Placement>;

/** For a layout saved before there was a button to grab with: near its usual spot. */
const LATER: Partial<Layout> = { grab: { x: 0.79, y: 0.52, size: 1, opacity: 0.6 } };

export const SIZE = { min: 0.6, max: 1.8, step: 0.1 } as const;
export const OPACITY = { min: 0.2, max: 1, step: 0.1 } as const;
/** The stick is only a hint, so it starts out fainter. */
export const usualOpacity = (id: Control): number => (id === 'stick' ? 0.4 : 0.6);

const within = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const tidy = (p: Placement): Placement => ({
  x: within(p.x, 0, 1),
  y: within(p.y, 0, 1),
  size: Math.round(within(p.size, SIZE.min, SIZE.max) * 100) / 100,
  opacity: Math.round(within(p.opacity, OPACITY.min, OPACITY.max) * 100) / 100,
});

/** Null, meaning the standard layout, unless every control is there and makes sense. */
export function parseLayout(text: string | null): Layout | null {
  try {
    const raw = JSON.parse(text ?? 'null') as Partial<Layout> | null;
    if (!raw) return null;
    const layout = {} as Layout;
    for (const id of CONTROLS) {
      const p = raw[id] ?? LATER[id];
      if (!p || ![p.x, p.y, p.size].every(Number.isFinite)) return null;
      // Layouts from before this could be chosen have none.
      layout[id] = tidy({ ...p, opacity: Number.isFinite(p.opacity) ? p.opacity : usualOpacity(id) });
    }
    return layout;
  } catch {
    return null;
  }
}
