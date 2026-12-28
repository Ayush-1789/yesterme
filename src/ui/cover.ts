import type { Camera, Point } from '../render/camera';

/** How often to look for things behind the elements, and for the elements themselves. Milliseconds. */
const COVER_MS = 100;
const MEASURE_MS = 500;
/** About how far a ship or a core reaches around its middle. Arena pixels. */
const THING = 16;

/** Marks what lies over the arena while something is behind it. style.css fades it. */
export class Cover {
  /** Measuring is slow, so only now and then. */
  private boxes: { element: HTMLElement; box: DOMRect }[] = [];
  private measuredAt = -Infinity;
  private coveredAt = 0;

  /** round: whether they are circles. */
  constructor(private readonly elements: () => readonly HTMLElement[], private readonly round = false) {}

  /** things: in arena pixels. */
  update(things: () => readonly Point[], camera: Camera): void {
    const now = performance.now();
    if (now - this.coveredAt < COVER_MS) return;
    this.coveredAt = now;
    if (now - this.measuredAt > MEASURE_MS) {
      this.measuredAt = now;
      this.boxes = this.elements().map((element) => ({ element, box: element.getBoundingClientRect() }));
    }
    const points = things().map((t) => camera.toPage(t));
    const reach = THING * camera.scale;
    for (const { element, box } of this.boxes) {
      const away = (p: Point) => this.round
        ? Math.hypot(p.x - box.left - box.width / 2, p.y - box.top - box.height / 2) - box.width / 2
        : Math.hypot(Math.max(box.left - p.x, 0, p.x - box.right), Math.max(box.top - p.y, 0, p.y - box.bottom));
      element.classList.toggle('behind', box.width > 0 && points.some((p) => away(p) < reach));
    }
  }
}
