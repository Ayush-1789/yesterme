/** The corners of a hexagon, for Graphics.poly. */
export function hexagon(x: number, y: number, r: number, turn: number): number[] {
  const corners: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = turn + (i * Math.PI) / 3;
    corners.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  return corners;
}

/** Halfway or less from the dark floor to a colour. Unlike a see-through fill, it hides what is under it. */
export function dim(color: number, share: number): number {
  const mix = (shift: number) => {
    const floor = (0x0b0f1f >> shift) & 255;
    return Math.round(floor + (((color >> shift) & 255) - floor) * share) << shift;
  };
  return mix(16) | mix(8) | mix(0);
}
