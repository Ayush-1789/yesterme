import { Sprite, type Container, type Texture } from 'pixi.js';

/** Grows on demand and hides what a frame does not use. */
export class SpritePool {
  private sprites: Sprite[] = [];
  private used = 0;
  constructor(
    private readonly parent: Container, private readonly texture: Texture,
    private readonly blendMode: 'add' | 'normal' = 'add',
  ) {}
  begin(): void {
    this.used = 0;
  }
  next(): Sprite {
    let s = this.sprites[this.used];
    if (!s) {
      s = new Sprite({ texture: this.texture, anchor: 0.5, blendMode: this.blendMode });
      this.sprites.push(s);
      this.parent.addChild(s);
    }
    this.used++;
    s.visible = true;
    return s;
  }
  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) this.sprites[i]!.visible = false;
  }
}
