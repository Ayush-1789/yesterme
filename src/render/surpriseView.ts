import { Container, Graphics } from 'pixi.js';
import { CORE } from '../config/balance';
import { SURPRISE, SURPRISES } from '../config/surprises';
import type { Game, Ghost } from '../sim/game';

const RED = 0xff4d5e;
const TAU = Math.PI * 2;

/** Meteors on their way, cores about to burst, and the one with a price on its head. */
export class SurpriseView {
  /** Under cores and ships. */
  private readonly floor = new Graphics();
  /** Over them. */
  private readonly over = new Graphics();

  constructor(floor: Container, over: Container) {
    floor.addChild(this.floor);
    over.addChild(this.over);
  }

  draw(game: Game, time: number, place: (g: Ghost) => { x: number; y: number }): void {
    const { floor, over } = this;
    floor.clear();
    over.clear();
    const s = game.surprises;
    if (!s) return;
    const { fuse, radius } = SURPRISE.meteors;
    for (const m of s.meteors) {
      const k = 1 - Math.max(0, m.left) / fuse;
      const { color } = SURPRISES.meteors;
      floor.circle(m.x, m.y, radius).fill({ color: RED, alpha: 0.07 + 0.1 * k }).stroke({ width: 2, color: RED, alpha: 0.9 })
        .circle(m.x, m.y, radius * k).fill({ color, alpha: 0.2 });
      // It comes in from the upper right, faster and faster.
      const away = (1 - k * k) * 520;
      const [x, y] = [m.x + away * 0.55, m.y - away];
      for (let i = 5; i > 0; i--) over.circle(x + i * 7, y - i * 13, 11 - i * 1.6).fill({ color, alpha: 0.5 - i * 0.08 });
      over.circle(x, y, 12).fill({ color: 0xffd9a0 }).circle(x, y, 17).stroke({ width: 4, color, alpha: 0.8 });
    }
    if (s.kind === 'rush') {
      const { lasts, blinks } = SURPRISE.rush;
      const soon = s.left < blinks;
      for (const c of game.cores) {
        if (!c.extra) continue;
        const r = CORE.radius + 9;
        over.moveTo(c.x, c.y - r).arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + (TAU * s.left) / lasts)
          .stroke({ width: 3, color: soon ? RED : SURPRISES.rush.color, alpha: soon && time % 12 < 5 ? 0.3 : 0.95 });
      }
    }
    if (s.kind === 'bounty' && s.marked?.alive && game.sees(s.marked.x, s.marked.y)) {
      const { lasts, blinks } = SURPRISE.bounty;
      const { x, y } = place(s.marked);
      const soon = s.left < blinks;
      const color = soon && time % 10 < 5 ? 0xffffff : SURPRISES.bounty.color;
      const r = s.marked.radius + 20;
      over.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (TAU * s.left) / lasts).stroke({ width: 4, color });
      // Four hairs of a crosshair, closing in as time runs out.
      for (let i = 0; i < 4; i++) {
        const a = (i * TAU) / 4 + time / 60;
        const [dx, dy] = [Math.cos(a), Math.sin(a)];
        over.moveTo(x + dx * (r + 3), y + dy * (r + 3)).lineTo(x + dx * (r + 14), y + dy * (r + 14));
      }
      over.stroke({ width: 4, color });
    }
  }
}
