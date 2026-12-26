import { SHIPS, ULTIMATES, type ShipId, type UltimateId } from '../config/ships';
import { ICONS, ICON_SIZE, type IconId } from '../render/icons';
import { ENEMY_LOOKS, SHIP_LOOKS, css } from '../render/looks';
import { make } from './dom';

const TAU = Math.PI * 2;
const paths = new Map<IconId, Path2D>();
function pathOf(id: IconId): Path2D {
  let path = paths.get(id);
  if (!path) paths.set(id, (path = new Path2D(ICONS[id])));
  return path;
}

/** turn: in radians, on top of how the icon was drawn. */
function drawIcon(c: CanvasRenderingContext2D, id: IconId, x: number, y: number, size: number, turn: number, color: string, glow = 0): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(size / ICON_SIZE, size / ICON_SIZE);
  c.translate(-ICON_SIZE / 2, -ICON_SIZE / 2);
  c.shadowColor = c.fillStyle = color;
  c.shadowBlur = glow;
  c.fill(pathOf(id));
  c.restore();
}

function canvasOf(width: number, height: number, className: string): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = make('canvas', className) as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

/** The ship on its own, large, flying straight up through the stars. */
function flight(c: CanvasRenderingContext2D, ship: ShipId, color: string): (time: number) => void {
  const { width: w, height: h } = c.canvas;
  const { icon, turns } = SHIP_LOOKS[ship];
  const fast = SHIPS[ship].speed;
  const stars = Array.from({ length: 46 }, () => ({ x: Math.random() * w, y: Math.random() * (h + 40), depth: 0.25 + Math.random() * 0.75 }));
  return (time) => {
    c.clearRect(0, 0, w, h);
    for (const s of stars) {
      const y = (s.y + time * 420 * s.depth * fast) % (h + 40) - 20;
      c.fillStyle = `rgb(163 177 209 / ${0.12 + 0.5 * s.depth})`;
      c.fillRect(s.x, y, 2 + s.depth, 8 + 26 * s.depth * fast);
    }
    const sway = Math.sin(time * 1.3);
    const x = w / 2 + sway * w * 0.07;
    const y = h * 0.46 + Math.sin(time * 2.1) * 7;
    const size = h * 0.56;
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const long = size * (0.5 + 0.12 * Math.sin(time * 31 + i * 2)) * (1 - i * 0.25);
      const g = c.createLinearGradient(0, y + size * 0.3, 0, y + size * 0.3 + long);
      g.addColorStop(0, i ? '#fff' : color);
      g.addColorStop(1, 'transparent');
      c.globalAlpha = 0.5;
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(x, y + size * 0.3 + long / 2, size * (0.1 - i * 0.025), long / 2, 0, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    // Leaning into each turn.
    drawIcon(c, icon, x, y, size, ((turns - 90) * Math.PI) / 180 + Math.cos(time * 1.3) * 0.16, color, 38);
  };
}

interface Foe { x: number; y: number; kind: 'chaser' | 'splitter' | 'shielder'; dead: number; hurt: boolean; friend: boolean; gun: number }
interface Shot { x: number; y: number; vx: number; vy: number; yours: boolean; left: number }

const LOOP = 6.2;
const FIRES = 1.7;
const LASTS: Record<UltimateId, number> = { nova: 0, decoy: 2.4, stop: 2.4, betrayal: 2.9 };

/** A few seconds of a fight, over and over, in which the ship uses its ultimate. Made for show: the real rules are in sim. */
class Demo {
  private time = 0;
  private me = { x: 0, y: 0, aim: 0 };
  private foes: Foe[] = [];
  private shots: Shot[] = [];
  private decoy: { x: number; y: number } | null = null;
  private rings: { x: number; y: number; r: number; age: number }[] = [];
  private gun = 0;
  private readonly kind: UltimateId;

  constructor(private readonly c: CanvasRenderingContext2D, private readonly ship: ShipId, private readonly color: string) {
    this.kind = SHIPS[ship].ultimate;
    this.restart();
  }

  private restart(): void {
    this.time = 0;
    this.shots = [];
    this.rings = [];
    this.decoy = null;
    this.me = { x: 320, y: 190, aim: 0 };
    this.foes = ([[90, 70, 'chaser'], [560, 90, 'splitter'], [110, 310, 'shielder'], [540, 300, 'chaser'], [330, 30, 'chaser']] as const)
      .map(([x, y, kind], i) => ({ x, y, kind, dead: 0, hurt: false, friend: false, gun: 0.3 + i * 0.2 }));
  }

  private get running(): boolean {
    return this.time >= FIRES && this.time < FIRES + LASTS[this.kind];
  }

  private kill(f: Foe): void {
    if (!f.dead) f.dead = 0.001;
  }

  private blast(x: number, y: number, r: number): void {
    this.rings.push({ x, y, r, age: 0 });
    for (const f of this.foes) if (Math.hypot(f.x - x, f.y - y) < r) this.kill(f);
    this.shots = this.shots.filter((s) => s.yours);
  }

  private shoot(from: { x: number; y: number }, to: { x: number; y: number }, yours: boolean): void {
    const a = Math.atan2(to.y - from.y, to.x - from.x);
    const v = yours ? 520 : 190;
    this.shots.push({ x: from.x + Math.cos(a) * 22, y: from.y + Math.sin(a) * 22, vx: Math.cos(a) * v, vy: Math.sin(a) * v, yours, left: yours ? 0.7 : 2.4 });
  }

  step(dt: number): void {
    const before = this.time;
    this.time += dt;
    if (this.time > LOOP) return this.restart();
    const { kind, me, time } = this;
    const at = (t: number) => before < t && time >= t;
    if (at(FIRES)) {
      if (kind === 'nova') this.blast(me.x, me.y, 340);
      else this.rings.push({ x: me.x, y: me.y, r: kind === 'stop' ? 700 : 80, age: 0 });
      if (kind === 'decoy') this.decoy = { x: me.x, y: me.y };
      if (kind === 'betrayal') this.nearest(me)!.friend = true;
    }
    if (kind !== 'nova' && at(FIRES + LASTS[kind])) {
      if (this.decoy) this.blast(this.decoy.x, this.decoy.y, 190);
      this.decoy = null;
      for (const f of this.foes) {
        if (f.hurt) this.kill(f);
        f.friend = false;
      }
    }
    // Where it flies: around the middle, or out of the way of its own decoy.
    const away = this.decoy ? 1 : 0;
    const orbit = time * (kind === 'stop' && this.running ? 2.6 : 1.1);
    const goal = { x: 320 + Math.cos(orbit) * (70 + 150 * away), y: 185 + Math.sin(orbit * 1.2) * (45 + 85 * away) };
    me.x += (goal.x - me.x) * Math.min(1, dt * 4);
    me.y += (goal.y - me.y) * Math.min(1, dt * 4);
    const target = this.nearest(me);
    if (target) {
      const to = Math.atan2(target.y - me.y, target.x - me.x);
      me.aim += Math.atan2(Math.sin(to - me.aim), Math.cos(to - me.aim)) * Math.min(1, dt * 12);
    }
    this.gun -= dt;
    // It holds its fire while something else does the work, so you can see what that is.
    if (target && this.gun <= 0 && kind === 'stop' && this.running) {
      this.gun = 0.12;
      this.shoot(me, target, true);
    }
    const frozen = kind === 'stop' && this.running;
    for (const f of this.foes) {
      if (f.dead) {
        f.dead += dt;
        continue;
      }
      if (frozen) continue;
      const prey = f.friend ? this.nearest(f) : this.decoy ?? me;
      if (!prey) continue;
      const d = Math.hypot(prey.x - f.x, prey.y - f.y);
      const v = f.friend ? 60 : this.decoy ? 75 : time > FIRES ? 26 : 40;
      if (d > (f.friend ? 90 : 62)) {
        f.x += ((prey.x - f.x) / d) * v * dt;
        f.y += ((prey.y - f.y) / d) * v * dt;
      }
      f.gun -= dt;
      if (f.gun > 0) continue;
      f.gun = f.friend ? 0.16 : 1.1;
      this.shoot(f, prey, f.friend);
    }
    this.shots = this.shots.filter((s) => {
      if (frozen && !s.yours) return true;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.left -= dt;
      if (this.decoy && !s.yours && Math.hypot(s.x - this.decoy.x, s.y - this.decoy.y) < 18) return false;
      const hit = s.yours && this.foes.find((f) => !f.dead && !f.friend && !f.hurt && Math.hypot(f.x - s.x, f.y - s.y) < 24);
      if (hit) {
        // In stopped time they only fall once it moves on.
        if (frozen) hit.hurt = true;
        else this.kill(hit);
        return false;
      }
      return s.left > 0;
    });
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < 0.6);
  }

  private nearest(to: { x: number; y: number }): Foe | null {
    let best: Foe | null = null;
    let least = Infinity;
    for (const f of this.foes) {
      const d = Math.hypot(f.x - to.x, f.y - to.y);
      if (!f.dead && !f.friend && !f.hurt && f !== to && d < least) [least, best] = [d, f];
    }
    return best;
  }

  draw(): void {
    const { c, color, me } = this;
    const { width: w, height: h } = c.canvas;
    c.fillStyle = '#070a14';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgb(36 48 79 / 0.6)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 40; x < w; x += 80) c.rect(x, -2, 0, h + 4);
    for (let y = 20; y < h; y += 80) c.rect(-2, y, w + 4, 0);
    c.stroke();
    const frozen = this.kind === 'stop' && this.running;
    if (frozen) {
      c.fillStyle = 'rgb(125 249 255 / 0.1)';
      c.fillRect(0, 0, w, h);
    }
    const left = 1 - (this.time - FIRES) / (LASTS[this.kind] || 1);
    const arc = (x: number, y: number, r: number) => {
      c.strokeStyle = color;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, left));
      c.stroke();
    };
    for (const f of this.foes) {
      const look = ENEMY_LOOKS[f.kind];
      if (f.dead) {
        if (f.dead > 0.45) continue;
        const k = f.dead / 0.45;
        c.globalAlpha = 1 - k;
        c.fillStyle = css(look.color);
        for (let i = 0; i < 10; i++) c.fillRect(f.x + Math.cos(i * 0.63) * 60 * k - 3, f.y + Math.sin(i * 0.63) * 60 * k - 3, 6, 6);
        c.globalAlpha = 1;
        continue;
      }
      c.globalAlpha = frozen ? 0.65 : 1;
      const turn = look.turns === null ? 0 : (look.turns * Math.PI) / 180 + Math.atan2(me.y - f.y, me.x - f.x);
      drawIcon(c, look.icon, f.x, f.y, look.size, turn, f.friend ? color : f.hurt ? '#fff' : css(look.color), 10);
      c.globalAlpha = 1;
      if (f.friend) arc(f.x, f.y, 32);
    }
    for (const s of this.shots) {
      c.fillStyle = s.yours ? color : '#ff7a8a';
      c.beginPath();
      if (s.yours) c.ellipse(s.x, s.y, 10, 3, Math.atan2(s.vy, s.vx), 0, TAU);
      else c.arc(s.x, s.y, 5.5, 0, TAU);
      c.fill();
    }
    const { icon, size, turns } = SHIP_LOOKS[this.ship];
    const nose = (turns * Math.PI) / 180;
    if (this.decoy) {
      c.globalAlpha = 0.65;
      drawIcon(c, icon, this.decoy.x, this.decoy.y, size * 1.15, this.time * 5, color, 14);
      c.globalAlpha = 1;
      arc(this.decoy.x, this.decoy.y, 34);
    }
    drawIcon(c, icon, me.x, me.y, size * 1.15, me.aim + nose, color, 16);
    for (const r of this.rings) {
      const k = r.age / 0.6;
      c.globalAlpha = 1 - k;
      c.strokeStyle = color;
      c.lineWidth = 9 * (1 - k) + 2;
      c.beginPath();
      c.arc(r.x, r.y, r.r * Math.sqrt(k), 0, TAU);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  /** Goes straight to the most telling moment, for those who want nothing to move. */
  still(): void {
    const until = FIRES + Math.max(0.15, LASTS[this.kind] * 0.6);
    while (this.time < until) this.step(1 / 60);
    this.draw();
  }
}

/** A ship, large and moving, and beside it what its ultimate does. It stops by itself once it is off the screen. */
export function shipStage(ship: ShipId, color: string): { ship: HTMLElement; demo: HTMLElement } {
  const [big, bigC] = canvasOf(560, 420, 'stage-ship');
  const [small, smallC] = canvasOf(640, 360, 'stage-demo');
  const { ultimate } = SHIPS[ship];
  big.setAttribute('role', 'img');
  big.setAttribute('aria-label', `The ${SHIPS[ship].name}`);
  small.setAttribute('role', 'img');
  small.setAttribute('aria-label', `${ULTIMATES[ultimate].name}: ${ULTIMATES[ultimate].help}`);
  const fly = flight(bigC, ship, color);
  const demo = new Demo(smallC, ship, color);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fly(1);
    demo.still();
    return { ship: big, demo: small };
  }
  let last = performance.now();
  const start = last;
  const frame = (now: number) => {
    if (!big.isConnected) return;
    demo.step(Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
    fly((now - start) / 1000);
    demo.draw();
    requestAnimationFrame(frame);
  };
  fly(0);
  demo.draw();
  requestAnimationFrame(frame);
  return { ship: big, demo: small };
}
