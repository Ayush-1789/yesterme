import { describe, expect, it } from 'vitest';
import { ARENA } from '../src/config/balance';
import { Camera } from '../src/render/camera';

const SCREENS = { laptop: [1366, 768], window: [1366, 641], macbook: [1440, 900], phone: [844, 390], phoneWithBrowserBar: [844, 340], tablet: [1024, 768] } as const;

describe('camera', () => {
  it('fills every screen, never shows past the walls, and always shows your ship', () => {
    for (const [name, [w, h]] of Object.entries(SCREENS)) {
      const camera = new Camera();
      camera.resize(w, h);
      const { view, scale } = camera;
      expect(view.w * scale, name).toBeCloseTo(w);
      expect(view.h * scale, name).toBeCloseTo(h);
      for (const x of [0, 300, ARENA.w / 2, ARENA.w]) {
        for (const y of [0, 200, ARENA.h / 2, ARENA.h]) {
          camera.follow({ x, y });
          expect(view.x, name).toBeGreaterThanOrEqual(0);
          expect(view.y, name).toBeGreaterThanOrEqual(0);
          expect(view.x + view.w, name).toBeLessThanOrEqual(ARENA.w + 1e-6);
          expect(view.y + view.h, name).toBeLessThanOrEqual(ARENA.h + 1e-6);
          expect(x >= view.x - 1e-6 && x <= view.x + view.w + 1e-6, name).toBe(true);
          expect(y >= view.y - 1e-6 && y <= view.y + view.h + 1e-6, name).toBe(true);
        }
      }
    }
  });

  it('shows the whole arena on a 16:9 screen, and stays still there', () => {
    const camera = new Camera();
    camera.resize(1920, 1080);
    camera.follow({ x: 40, y: 700 });
    expect(camera.view).toEqual({ x: 0, y: 0, w: ARENA.w, h: ARENA.h });
  });
});
