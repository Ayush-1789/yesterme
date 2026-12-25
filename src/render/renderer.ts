import { Application, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import {
  ARENA, BOSS, BULLET, COMBO, CORE, PLAYER, GHOST, ROUND, ULTIMATE, UPGRADE,
} from '../config/balance';
import { bladeAngle, type Beam, type Game, type GameEvent, type Ghost, type Ship } from '../sim/game';
import { createTextures, type Textures } from './textures';

const COLOR = { player: 0x7df9ff, core: 0xffd166, dim: 0x24304f, floor: 0x090c18, hurt: 0xff4d5e };
/** One for each ghost that can be alive. No cyan or gold: those are you and the cores. */
const GHOST_COLORS = [
  0xff5fa2, 0x6f8fff, 0xff8a3d, 0x62f08c, 0xa974ff, 0xff4f4f, 0xb4e643, 0xf56bff,
];
const SHADOW_COLOR = 0xf4f0ff;
/** The shadow has round -1. Boss rounds leave no ghost, so they use up no colour. */
export const ghostColor = (round: number): number =>
  round < 1
    ? SHADOW_COLOR
    : GHOST_COLORS[(round - 1 - Math.floor(round / ROUND.bossEvery)) % GHOST_COLORS.length]!;
/** A hostile bullet looks like whoever fired it. Owner 0 is the boss's heart. */
const bulletColor = (owner: number): number => (owner === 0 ? 0xff7a8a : ghostColor(owner));

const MOVE_NAMES = { charge: 'Charge!', crossfire: 'Crossfire!', scatter: 'Break formation!' } as const;

const MAX_PARTICLES = 500;
/** Radius of the ring texture as drawn at particle size 1. */
const RING_RADIUS = 56;

/** Grows on demand and hides what a frame does not use. */
class SpritePool {
  private sprites: Sprite[] = [];
  private used = 0;
  constructor(private readonly parent: Container, private readonly texture: Texture) {}
  begin(): void {
    this.used = 0;
  }
  next(): Sprite {
    let s = this.sprites[this.used];
    if (!s) {
      s = new Sprite({ texture: this.texture, anchor: 0.5, blendMode: 'add' });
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

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; size: number; color: number; ring: boolean;
}

/** Draws the game. Reads game state and never writes to it. */
export class Renderer {
  private readonly app = new Application();
  private readonly world = new Container();
  private tex!: Textures;
  private pools!: Record<'core' | 'streak' | 'ball' | 'spark' | 'ring' | 'ship' | 'blade' | 'mine' | 'heart', SpritePool>;
  private labels: Text[] = [];
  private bars = new Graphics();
  private warnings = new Graphics();
  private particles: Particle[] = [];
  private prev = { x: 0, y: 0, ghosts: [] as { x: number; y: number }[] };
  private popups: { text: Text; life: number }[] = [];
  private banner: Text | null = null;
  private bannerLife = 0;
  /** Railgun beams that have just fired, fading out. */
  private flashes: { x: number; y: number; aim: number; color: number; life: number }[] = [];
  private shake = 0;
  /** The player's own setting. The system's reduced motion setting also turns shaking off. */
  shakes = true;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      width: ARENA.w,
      height: ARENA.h,
      background: COLOR.floor,
      antialias: true,
      preference: 'webgl',
      resolution: 1,
      autoStart: false,
      sharedTicker: false,
    });
    host.appendChild(this.app.canvas);
    this.tex = createTextures();

    const grid = new Graphics();
    for (let x = 80; x < ARENA.w; x += 80) grid.moveTo(x, 0).lineTo(x, ARENA.h);
    for (let y = 80; y < ARENA.h; y += 80) grid.moveTo(0, y).lineTo(ARENA.w, y);
    grid.stroke({ width: 1, color: COLOR.dim, alpha: 0.45 });

    const layer = () => this.world.addChild(new Container());
    this.app.stage.addChild(this.world);
    this.world.addChild(grid);
    const [fx, things, ships, shots, text] = [layer(), layer(), layer(), layer(), layer()];
    fx.addChild(this.warnings);
    this.pools = {
      spark: new SpritePool(fx, this.tex.spark),
      ring: new SpritePool(fx, this.tex.ring),
      mine: new SpritePool(things, this.tex.mine),
      heart: new SpritePool(ships, this.tex.heart),
      blade: new SpritePool(ships, this.tex.blade),
      core: new SpritePool(things, this.tex.core),
      ship: new SpritePool(ships, this.tex.ship),
      streak: new SpritePool(shots, this.tex.streak),
      ball: new SpritePool(shots, this.tex.ball),
    };
    text.addChild(this.bars);
    this.labelLayer = text;

    const fit = () => {
      const width = host.clientWidth || ARENA.w;
      this.app.renderer.resolution = Math.min(devicePixelRatio || 1, 2);
      this.app.renderer.resize(width, (width * ARENA.h) / ARENA.w);
      this.app.stage.scale.set(width / ARENA.w);
    };
    new ResizeObserver(fit).observe(host);
    fit();
  }
  private labelLayer!: Container;

  /** Call before each sim step, so frames can blend between ticks. */
  capture(game: Game): void {
    this.prev = {
      x: game.player.x,
      y: game.player.y,
      ghosts: game.ghosts.map((g) => ({ x: g.x, y: g.y })),
    };
  }

  reset(game: Game): void {
    this.particles = [];
    for (const p of this.popups) p.text.destroy();
    this.popups = [];
    this.flashes = [];
    this.bannerLife = 0;
    this.shake = 0;
    this.capture(game);
  }

  /** Call after each sim step. */
  onEvents(game: Game, events: readonly GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          if (!e.hostile) this.burst(e.x, e.y, COLOR.player, 1, 1);
          break;
        case 'beam':
          this.flashes.push({ x: e.x, y: e.y, aim: e.aim, color: e.hostile ? COLOR.hurt : COLOR.player, life: 1 });
          this.shake = Math.max(this.shake, 5);
          break;
        case 'swap':
          // Otherwise you would seem to fly there.
          this.prev.x = e.x;
          this.prev.y = e.y;
          for (const [x, y] of [[e.fromX, e.fromY], [e.x, e.y]] as const) {
            this.burst(x, y, COLOR.player, 24, 8);
            this.ring(x, y, COLOR.player, 1.6);
          }
          break;
        case 'dash':
          this.ring(e.x, e.y, COLOR.player, 0.5);
          break;
        case 'bounce':
          this.burst(e.x, e.y, 0xffffff, 3, 2);
          break;
        case 'blocked':
          this.burst(e.x, e.y, COLOR.dim, 3, 2);
          break;
        case 'ultimate':
          this.burst(e.x, e.y, COLOR.player, 60, 16);
          this.ring(e.x, e.y, COLOR.player, ULTIMATE.radius / RING_RADIUS);
          this.ring(e.x, e.y, 0xffffff, (ULTIMATE.radius * 0.6) / RING_RADIUS);
          this.shake = Math.max(this.shake, 16);
          break;
        case 'bossMove':
          if (e.move in MOVE_NAMES) {
            this.announce(MOVE_NAMES[e.move as keyof typeof MOVE_NAMES], 1.2);
            this.ring(e.x, e.y, COLOR.core, 2.2);
          }
          break;
        case 'bossRam':
          this.ring(e.x, e.y, COLOR.hurt, 2);
          this.shake = Math.max(this.shake, 8);
          break;
        case 'bossStunned':
          this.burst(e.x, e.y, 0xffffff, 40, 12);
          this.ring(e.x, e.y, 0xffffff, 2.5);
          this.announce('Stunned: double damage!', 1.6);
          this.shake = Math.max(this.shake, 18);
          break;
        case 'shadowRises':
          this.burst(e.x, e.y, SHADOW_COLOR, 60, 12);
          this.ring(e.x, e.y, SHADOW_COLOR, 5);
          this.announce(
            `Your shadow repeats what you did ${BOSS.shadow.delay / 60} seconds ago. +${BOSS.shadow.extraTicks / 60} seconds!`,
            4,
          );
          this.shake = Math.max(this.shake, 18);
          break;
        case 'bossExposed':
          this.ring(e.x, e.y, COLOR.hurt, 3);
          this.announce('The heart is exposed!', 1.6);
          this.shake = Math.max(this.shake, 12);
          break;
        case 'bossKilled':
          for (const color of [COLOR.hurt, COLOR.core, 0xffffff]) this.burst(e.x, e.y, color, 50, 16);
          this.ring(e.x, e.y, COLOR.core, 6);
          this.ring(e.x, e.y, 0xffffff, 3.5);
          this.shake = Math.max(this.shake, 24);
          break;
        case 'nearMiss':
          this.burst(e.x, e.y, 0xffffff, 5, 3);
          break;
        case 'explosion': {
          const color = e.hostile ? COLOR.hurt : COLOR.player;
          this.burst(e.x, e.y, color, 26, 9);
          this.ring(e.x, e.y, color, e.radius / RING_RADIUS);
          this.shake = Math.max(this.shake, 6);
          break;
        }
        case 'coreHit':
          this.burst(e.x, e.y, COLOR.core, 4, 3);
          break;
        case 'coreSmashed':
          this.burst(e.x, e.y, COLOR.core, 16, 5);
          this.ring(e.x, e.y, COLOR.core, 0.6);
          this.shake = Math.max(this.shake, 3);
          break;
        case 'ghostHit':
          this.burst(e.x, e.y, ghostColor(e.round), 6, 4);
          break;
        case 'ghostKilled':
          this.burst(e.x, e.y, ghostColor(e.round), 34, 8);
          this.ring(e.x, e.y, ghostColor(e.round), 1.2);
          if (!game.boss) this.popup(e.x, e.y, `+${GHOST.coreValue}`);
          this.shake = Math.max(this.shake, 8);
          break;
        case 'shieldBroken': {
          const color = e.round === 0 ? COLOR.player : ghostColor(e.round);
          this.burst(e.x, e.y, color, 18, 6);
          this.ring(e.x, e.y, color, 1);
          this.shake = Math.max(this.shake, 5);
          break;
        }
        case 'shieldBack':
          this.ring(e.x, e.y, e.round === 0 ? COLOR.player : ghostColor(e.round), 0.8);
          break;
        case 'playerHit':
          this.burst(e.x, e.y, COLOR.hurt, 30, 8);
          this.ring(e.x, e.y, COLOR.hurt, 1.5);
          this.shake = Math.max(this.shake, 14);
          break;
      }
    }
    if (game.tick % 3 === 0) {
      for (const g of game.ghosts) {
        if (g.alive && (g.role !== 'heart' && (g.role !== 'self' || game.boss?.move === 'scatter'))) this.trail(g.x, g.y, ghostColor(g.round));
      }
    }
    if (game.player.dashTicks > 0) this.trail(game.player.x, game.player.y, COLOR.player);
  }

  /** dt runs slow in slow motion, realDt never does. alpha: how far we are between the previous tick and the current one, 0 to 1. */
  draw(game: Game, alpha: number, dt: number, realDt = dt): void {
    const mix = (a: number, b: number) => a + (b - a) * alpha;
    const pools = Object.values(this.pools);
    pools.forEach((p) => p.begin());
    const time = game.tick + alpha;

    this.drawParticles(dt);
    this.drawPopups(dt);

    for (const c of game.cores) {
      const s = this.pools.core.next();
      const grow = Math.min(1, (time - c.bornTick) / 10 + (game.tick === 0 ? 1 : 0.2));
      s.position.set(c.x, c.y);
      s.rotation = Math.sin((time + c.x) / 40) * 0.25;
      s.scale.set((grow * (1 + Math.sin((time + c.y) / 12) * 0.06)) / 2);
      s.tint = c.hp > CORE.hp / 2 ? COLOR.core : 0xffffff;
    }

    this.drawBombs(game);
    this.drawBossWarnings(game);
    this.drawBeams(game, dt);

    // Blade angles match where the last step tested them, blended like positions are.
    const ghostBlades = Math.max(0, game.ghostTime - game.rate * (2 - alpha));
    const ownBlades = Math.max(0, game.tick - 2 + alpha);

    this.bars.clear();
    // There can be fewer ghosts than last time, after erasing one or starting over.
    for (const l of this.labels.slice(game.ghosts.length)) l.visible = false;
    game.ghosts.forEach((g, i) => {
      const label = this.label(i);
      label.visible = g.alive && g.round > 0;
      if (!g.alive) return;
      const from = this.prev.ghosts[i] ?? g;
      const x = mix(from.x, g.x);
      const y = mix(from.y, g.y);
      if (g.role === 'heart') {
        this.drawHeart(g, x, y, time, game.bossStunned);
        return;
      }
      const color = ghostColor(g.round);
      const s = this.pools.ship.next();
      s.position.set(x, y);
      s.rotation = (g.aim / 1024) * Math.PI * 2;
      s.scale.set(0.5);
      s.tint = color;
      // In a boss round, the bright one is the one attacking.
      const resting = g.role === 'self' && game.boss?.move === 'turns' && game.boss.active !== g;
      s.alpha = g.dashing || g.flying ? 0.35 : resting ? 0.55 : 1;
      if (g.role === 'self' && game.bossStunned) s.rotation += Math.sin(time / 2) * 0.4;
      label.text = String(g.round);
      label.tint = color;
      label.position.set(x, y - 36);
      const wide = g.role === 'shadow' ? 80 : 32;
      this.bars.rect(x - wide / 2, y - 26, wide, 4).fill({ color: COLOR.dim });
      this.bars.rect(x - wide / 2, y - 26, (wide * g.hp) / g.maxHp, 4).fill({ color });
      if (g.guard) this.drawGuard(x, y, color);
      if (g.rage > 0) this.drawRage(x, y, time, COLOR.hurt);
      this.drawBlades(g, x, y, ghostBlades, COLOR.hurt);
    });

    const p = game.player;
    if (game.status !== 'dead') {
      const x = mix(this.prev.x, p.x);
      const y = mix(this.prev.y, p.y);
      const s = this.pools.ship.next();
      s.position.set(x, y);
      s.rotation = (p.aim / 1024) * Math.PI * 2;
      s.scale.set(0.55);
      s.tint = COLOR.player;
      const blinking = game.tick > 0 && p.invuln > 0 && p.dashTicks === 0 && game.tick % 10 < 5;
      s.alpha = blinking ? 0.35 : 1;
      if (game.charge >= ULTIMATE.charge) {
        const ready = this.pools.ring.next();
        ready.position.set(x, y);
        ready.scale.set(0.2 + Math.sin(time / 6) * 0.015);
        ready.alpha = 0.8;
        ready.tint = COLOR.core;
      }
      if (game.tick === 0) {
        // Countdown: show you where you are among your ghosts.
        const here = this.pools.ring.next();
        here.position.set(x, y);
        here.scale.set(0.32);
        here.alpha = 0.9;
        here.tint = COLOR.player;
      }
      if (p.guard) this.drawGuard(x, y, COLOR.player);
      if (p.rage > 0) this.drawRage(x, y, time, COLOR.core);
      this.drawBlades(p, x, y, ownBlades, COLOR.player);
      if (p.dashCooldown > 0) {
        const ready = 1 - p.dashCooldown / PLAYER.dashCooldown;
        this.bars.rect(x - 14, y + 22, 28, 3).fill({ color: COLOR.dim });
        this.bars.rect(x - 14, y + 22, 28 * ready, 3).fill({ color: COLOR.player });
      }
    }

    for (const b of game.bullets) {
      const s = (b.blade ? this.pools.blade : b.hostile ? this.pools.ball : this.pools.streak).next();
      const behind = (1 - alpha) * (b.hostile ? game.rate : 1);
      s.position.set(b.x - b.vx * behind, b.y - b.vy * behind);
      s.rotation = b.blade ? time / 3 : (b.aim / 1024) * Math.PI * 2;
      s.scale.set(b.blade ? 0.5 : (0.5 * b.radius) / BULLET.radius);
      s.tint = b.blade && b.hostile ? COLOR.hurt : b.hostile ? bulletColor(b.owner) : COLOR.player;
      // Fade at the end of the range, but keep hostile shots readable.
      s.alpha = Math.max(b.hostile ? 0.6 : 0.2, Math.min(1, (b.ticksLeft * Math.abs(BULLET.speed)) / 60));
    }

    pools.forEach((pool) => pool.end());

    this.shake *= Math.pow(0.001, realDt);
    const amount = !this.shakes || this.calm.matches || this.shake < 0.2 ? 0 : this.shake;
    this.world.position.set((Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount);
    this.app.render();
  }

  /** The line a charge will take, and where scattering ghosts are headed. */
  private drawBossWarnings(game: Game): void {
    const { boss } = game;
    if (!boss || boss.defeated || boss.shadow) return;
    const { heart } = boss;
    const since = game.ghostTime - boss.moveStart;
    if (boss.move === 'charge' && boss.stunnedAt < 0) {
      const { warn, lock, wallMargin: m } = BOSS.charge;
      const a = (boss.chargeAim / 1024) * Math.PI * 2;
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      const toWall = Math.min(
        dx > 0 ? (ARENA.w - m - heart.x) / dx : dx < 0 ? (m - heart.x) / dx : Infinity,
        dy > 0 ? (ARENA.h - m - heart.y) / dy : dy < 0 ? (m - heart.y) / dy : Infinity,
      );
      const half = heart.shielded ? BOSS.orbit + GHOST.radius : BOSS.heartRadius;
      const reach = Math.max(0, toWall) + half;
      const [ex, ey] = [heart.x + dx * reach, heart.y + dy * reach];
      // Turns solid once the line is locked: that is the moment to move.
      const locked = since >= warn - lock;
      this.warnings
        .poly([
          heart.x - dy * half, heart.y + dx * half, ex - dy * half, ey + dx * half,
          ex + dy * half, ey - dx * half, heart.x + dy * half, heart.y - dx * half,
        ])
        .fill({ color: COLOR.hurt, alpha: locked ? 0.28 : 0.1 })
        .stroke({ width: locked ? 3 : 1, color: COLOR.hurt, alpha: locked ? 0.9 : 0.5 });
    }
    if (boss.move === 'scatter' && since < BOSS.scatter.travel) {
      for (const g of boss.selves) {
        if (!g.alive || !g.track) continue;
        const [x, y] = [g.track.x[boss.scatterFrom]!, g.track.y[boss.scatterFrom]!];
        const color = ghostColor(g.round);
        this.warnings
          .moveTo(g.x, g.y).lineTo(x, y).stroke({ width: 2, color, alpha: 0.5 })
          .circle(x, y, 22).stroke({ width: 2, color, alpha: 0.9 });
      }
    }
    if (boss.move === 'crossfire' && since < BOSS.crossfire.warn) {
      const k = since / BOSS.crossfire.warn;
      this.warnings
        .circle(heart.x, heart.y, 160 - 60 * k)
        .stroke({ width: 3, color: COLOR.hurt, alpha: 0.3 + 0.6 * k });
    }
  }

  private drawHeart(g: Ghost, x: number, y: number, time: number, stunned: boolean): void {
    const s = this.pools.heart.next();
    s.position.set(x, y);
    s.rotation = stunned ? Math.sin(time / 2) * 0.15 : time / 50;
    s.scale.set((g.shielded ? 1 : 1.05 + Math.sin(time / 5) * 0.08) / 2);
    s.tint = stunned ? COLOR.core : g.shielded ? 0x8f9cc0 : COLOR.hurt;
    s.alpha = 1;
    if (g.shielded) {
      const shield = this.pools.ring.next();
      shield.position.set(x, y);
      shield.scale.set(0.4);
      shield.alpha = 0.7;
      shield.tint = 0xb8c6ee;
      return;
    }
    this.bars.rect(x - 60, y - 56, 120, 7).fill({ color: COLOR.dim });
    this.bars.rect(x - 60, y - 56, (120 * g.hp) / g.maxHp, 7).fill({ color: COLOR.hurt });
  }

  /** A Shield that has not been used yet. */
  private drawGuard(x: number, y: number, color: number): void {
    const s = this.pools.ring.next();
    s.position.set(x, y);
    s.scale.set(0.27);
    s.alpha = 0.75;
    s.tint = color;
  }

  private drawBlades(ship: Ship, x: number, y: number, at: number, color: number): void {
    const { blades } = ship.build;
    if (ship.bladesOut > 0) return;
    for (let i = 0; i < blades; i++) {
      const a = (bladeAngle(at, i, blades) / 1024) * Math.PI * 2;
      const s = this.pools.blade.next();
      s.position.set(
        x + Math.cos(a) * UPGRADE.orbital.distance,
        y + Math.sin(a) * UPGRADE.orbital.distance,
      );
      s.rotation = a * 3;
      s.scale.set((0.5 * ship.build.bladeRadius) / UPGRADE.orbital.radius);
      s.tint = color;
    }
  }

  /** Last stand: a fast pulse for as long as it lasts. */
  private drawRage(x: number, y: number, time: number, color: number): void {
    const s = this.pools.ring.next();
    s.position.set(x, y);
    s.scale.set(0.3 + Math.sin(time / 2) * 0.05);
    s.alpha = 0.9;
    s.tint = color;
  }

  /** The line a ghost's beam is about to take, then every beam that has just fired. */
  private drawBeams(game: Game, dt: number): void {
    const line = ({ x, y, aim }: Pick<Beam, 'x' | 'y' | 'aim'>, width: number, color: number, alpha: number) => {
      const a = (aim / 1024) * Math.PI * 2;
      const far = ARENA.w + ARENA.h;
      this.warnings
        .moveTo(x, y).lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far)
        .stroke({ width, color, alpha });
    };
    const { hostileRadius, radius, ghostFuse } = COMBO.railgun;
    for (const b of game.beams) {
      const near = 1 - b.fuse / ghostFuse;
      line(b, hostileRadius * 2, COLOR.hurt, 0.1 + 0.2 * near);
      line(b, 2, COLOR.hurt, 0.5 + 0.5 * near);
    }
    for (const f of this.flashes) {
      line(f, radius * 2.4 * f.life, f.color, f.life * 0.7);
      line(f, radius * f.life, 0xffffff, f.life);
      f.life -= dt * 4;
    }
    this.flashes = this.flashes.filter((f) => f.life > 0);
  }

  /** Mines, and a filling circle that shows where and when a ghost's bomb goes off. */
  private drawBombs(game: Game): void {
    this.warnings.clear();
    for (const b of game.bombs) {
      const hostile = b.owner !== 0;
      const color = hostile ? COLOR.hurt : COLOR.player;
      // Storms and saws hit nothing by themselves: the circle only says who is about to let go.
      const radius = b.radius || 46;
      if (b.kind === 'mine') {
        const armed = b.age >= UPGRADE.mines.armTicks;
        const fading = UPGRADE.mines.life - b.age < 45;
        const s = this.pools.mine.next();
        s.position.set(b.x, b.y);
        s.scale.set(0.5);
        s.rotation = Math.PI / 4;
        s.tint = color;
        if (b.homes) s.rotation += b.age / 8;
        s.alpha = !armed || fading ? 0.4 : 1;
        if (b.pulls && armed) {
          const wave = 1 - (b.age % 40) / 40;
          this.warnings.circle(b.x, b.y, UPGRADE.mines.pullRadius * wave).stroke({ width: 1, color, alpha: 0.5 * (1 - wave) });
        }
        if (hostile && armed && b.fuse === null) {
          this.warnings.circle(b.x, b.y, UPGRADE.mines.trigger).stroke({ width: 1, color, alpha: 0.35 });
        }
      }
      if (hostile && b.fuse !== null) {
        const done = Math.min(1, Math.max(0, 1 - b.fuse / Math.max(1, b.fuseFrom)));
        this.warnings
          .circle(b.x, b.y, radius).stroke({ width: 2, color, alpha: 0.9 })
          .circle(b.x, b.y, radius * done).fill({ color, alpha: 0.25 });
      }
    }
  }

  private drawParticles(dt: number): void {
    const frames = dt * 60;
    const drag = Math.pow(0.92, frames);
    this.particles = this.particles.filter((q) => (q.life -= frames) > 0);
    for (const q of this.particles) {
      q.x += q.vx * frames;
      q.y += q.vy * frames;
      q.vx *= drag;
      q.vy *= drag;
      const left = q.life / q.maxLife;
      const s = (q.ring ? this.pools.ring : this.pools.spark).next();
      s.position.set(q.x, q.y);
      s.scale.set(q.ring ? (q.size * (1 - left * left)) / 2 : (q.size * left) / 2);
      s.alpha = left;
      s.tint = q.color;
    }
  }

  private label(i: number): Text {
    let t = this.labels[i];
    if (!t) {
      t = this.makeText('', 14);
      this.labels.push(t);
    }
    return t;
  }

  private makeText(text: string, fontSize: number, layer: Container = this.labelLayer): Text {
    const t = new Text({
      text,
      anchor: 0.5,
      resolution: 2,
      style: { fontFamily: 'system-ui, sans-serif', fontSize, fontWeight: '700', fill: 0xffffff },
    });
    layer.addChild(t);
    return t;
  }

  /** Floating text in the core colour, so it reads as progress towards the quota. */
  private popup(x: number, y: number, message: string): void {
    const text = this.makeText(message, 30);
    text.tint = COLOR.core;
    const side = text.width / 2 + 10;
    text.position.set(Math.min(ARENA.w - side, Math.max(side, x)), Math.max(y, 100));
    this.popups.push({ text, life: 1 });
  }

  /** One line under the timer, drawn behind the ships so it never hides them. */
  announce(message: string, seconds: number): void {
    this.banner ??= this.makeText('', 24, this.warnings.parent!);
    this.banner.text = message;
    this.banner.tint = COLOR.core;
    this.banner.position.set(ARENA.w / 2, 112);
    this.bannerLife = seconds;
  }

  private drawPopups(dt: number): void {
    this.bannerLife = Math.max(0, this.bannerLife - dt);
    if (this.banner) this.banner.alpha = Math.min(0.85, this.bannerLife * 3);
    this.popups = this.popups.filter((p) => {
      p.life -= dt;
      p.text.y -= 40 * dt;
      p.text.alpha = Math.max(0, Math.min(1, p.life * 2));
      if (p.life <= 0) p.text.destroy();
      return p.life > 0;
    });
  }

  private add(p: Omit<Particle, 'maxLife'>): void {
    if (this.particles.length < MAX_PARTICLES) this.particles.push({ ...p, maxLife: p.life });
  }

  private burst(x: number, y: number, color: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.add({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 14 + Math.random() * 20, size: 0.6 + Math.random() * 0.7, color, ring: false,
      });
    }
  }

  private ring(x: number, y: number, color: number, size: number): void {
    this.add({ x, y, vx: 0, vy: 0, life: 22, size, color, ring: true });
  }

  private trail(x: number, y: number, color: number): void {
    this.add({ x, y, vx: 0, vy: 0, life: 22, size: 0.9, color, ring: false });
  }
}
