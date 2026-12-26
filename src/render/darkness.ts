import { Sprite, Texture, type Container } from 'pixi.js';
import { ARENA } from '../config/balance';

/** It is soft anyway, so it is drawn small and stretched. */
const SCALE = 4;

/** Black over the whole arena, with round holes to see through. */
export class Darkness {
  private readonly sprite: Sprite;
  private readonly shade: CanvasRenderingContext2D;

  constructor(layer: Container) {
    const canvas = document.createElement('canvas');
    canvas.width = ARENA.w / SCALE;
    canvas.height = ARENA.h / SCALE;
    this.shade = canvas.getContext('2d')!;
    this.sprite = new Sprite({ texture: Texture.from(canvas), scale: SCALE, visible: false });
    layer.addChild(this.sprite);
  }

  hide(): void {
    this.sprite.visible = false;
  }

  /** alpha: how dark, for all but the holes. */
  draw(holes: readonly { x: number; y: number }[], radius: number, alpha = 1): void {
    const c = this.shade;
    const { width, height } = c.canvas;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, width, height);
    c.fillStyle = 'rgb(2 3 8 / 0.985)';
    c.fillRect(0, 0, width, height);
    c.globalCompositeOperation = 'destination-out';
    for (const o of holes) {
      const [x, y, r] = [o.x / SCALE, o.y / SCALE, radius / SCALE];
      const g = c.createRadialGradient(x, y, r * 0.55, x, y, r);
      g.addColorStop(0, 'rgb(0 0 0 / 1)');
      g.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    this.sprite.texture.source.update();
    this.sprite.alpha = alpha;
    this.sprite.visible = true;
  }
}
