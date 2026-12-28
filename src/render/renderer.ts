import { Application, Container, Graphics, Text } from 'pixi.js';
import {
  ARENA, BOSS, BULLET, COMBO, CORE, PLAYER, GHOST, ULTIMATE, UPGRADE,
} from '../config/balance';
import { ENEMIES, ENEMY_IDS, ownerOf, type EnemyId, type Threat } from '../config/enemies';
import { GRAB } from '../config/grab';
import { SURPRISES } from '../config/surprises';
import { WEAPON, type WeaponId } from '../config/weapons';
import { DROP, DROPS, DROP_IDS, type DropId } from '../config/drops';
import { SHIP_IDS, type ShipId } from '../config/ships';
import { lookOf } from '../config/shop';
import { bladeAngle, type Beam, type Game, type GameEvent, type Ghost, type Ship } from '../sim/game';
import { ENEMY_LOOKS, SHADOW_COLOR, ghostColor, labelOf } from './looks';
import { ArenaView } from './arenaView';
import { Backdrop } from './backdrop';
import { Camera } from './camera';
import { SpritePool } from './spritePool';
import { SurpriseView } from './surpriseView';
import { SHIP_STYLES, createTextures, type ShipStyle, type Textures } from './textures';
import { TitanView } from './titanView';
import { TWIN_COLOR, TwistView } from './twistView';
import type { Wallet } from '../ui/wallet';

export { ghostColor };

/** Player changes with the colour you wear. */
const COLOR = { player: 0x7df9ff, core: 0xffd166, dim: 0x24304f, floor: 0x090c18, hurt: 0xff4d5e };
/** A hostile bullet looks like whoever fired it. Owner 0 is the boss's heart. */
const bulletColor = (owner: number): number => (owner === 0 ? 0xff7a8a : ghostColor(owner));

const MOVE_NAMES = { charge: 'Charge!', crossfire: 'Crossfire!', scatter: 'Break formation!' } as const;

const FIRST_COLOR = COLOR.player;
const GLITCH_SECONDS = 1;

/** Nothing flies this far in one step. */
const LEAP = 80;
const MAX_PARTICLES = 500;
/** Radius of the ring texture as drawn at particle size 1. */
const RING_RADIUS = 56;

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; size: number; color: number;
  /** A line points where turn says and gets shorter as it fades. */
  shape: 'spark' | 'ring' | 'line';
  turn?: number;
}

/** What firing each weapon does to the picture. Only you see it: nothing here moves your ship. */
const RECOIL: Readonly<Record<WeaponId, {
  /** Pixels the view jumps back, and your ship within it. */
  view: number; ship: number;
  /** Sparks out of the muzzle, how fast, and half the angle they spread over in radians. */
  sparks: number; speed: number; half: number;
}>> = {
  blaster: { view: 1.6, ship: 3, sparks: 2, speed: 8, half: 0.35 },
  shotgun: { view: 11, ship: 9, sparks: 16, speed: 15, half: 0.5 },
  beam: { view: 7, ship: 7, sparks: 9, speed: 12, half: 0.2 },
  blade: { view: 4, ship: 5, sparks: 6, speed: 7, half: 1.1 },
};
/** A boss goes out in blasts: seconds after the first one, and how far from it. */
const BOSS_BLASTS = [[0.16, 46], [0.32, 60], [0.5, 40], [0.72, 74], [0.95, 0]] as const;
/** How close the view goes to a dying boss, and for how long. */
const CLOSE_UP = { zoom: 0.22, seconds: 1.7 } as const;

/** Draws the game. Reads game state and never writes to it. */
export class Renderer {
  private readonly app = new Application();
  /** Everything that shakes: the floor, and the world on it. */
  private readonly scene = new Container();
  private readonly world = new Container();
  private backdrop!: Backdrop;
  readonly camera = new Camera();
  /** Where recoil has thrown the view, and your ship. Both swing back. */
  private kick = { x: 0, y: 0, ship: 0 };
  /** What still has to blow up, in real seconds. */
  private due: { left: number; go: () => void }[] = [];
  private closeUp = { x: 0, y: 0, left: 0 };
  /** A white flash over everything. */
  private readonly flash = new Graphics();
  /** Behind the title: no names, no messages, and how far it has faded in. Null: a game of yours. */
  show: number | null = null;
  private tex!: Textures;
  private pools!: Record<'core' | 'orb' | 'streak' | 'ball' | 'spark' | 'line' | 'ring' | 'blade' | 'mine' | 'heart', SpritePool>;
  private ships!: Record<ShipId, Record<ShipStyle, SpritePool>>;
  private drops!: Record<DropId, SpritePool>;
  private dropLabel: Text | null = null;
  /** How big you are drawn, times normal: you do not turn into a giant all at once. */
  private grown = 1;
  private enemies!: Record<EnemyId, SpritePool>;
  private twists!: TwistView;
  private place!: ArenaView;
  private surprises!: SurpriseView;
  private titans!: TitanView;
  /** Enemies you already know need no name above them. */
  met: ReadonlySet<Threat> = new Set();
  /** The ghost that has got you most, by its round. */
  rival: number | null = null;
  private wearing: Wallet['wearing'] = {};
  /** Where you broke up into static, and seconds left of it. */
  private static = { x: 0, y: 0, left: 0 };
  private labels: Text[] = [];
  private bars = new Graphics();
  private warnings = new Graphics();
  private particles: Particle[] = [];
  private alertLayers!: { light: Container; dark: Container };
  private prev = { x: 0, y: 0, ghosts: new Map<Ghost, { x: number; y: number }>(), twin: null as { x: number; y: number } | null };
  private popups: { text: Text; life: number }[] = [];
  private banner: Text | null = null;
  private bannerLife = 0;
  private bannerLow = false;
  /** Railgun beams that have just fired, fading out. */
  private flashes: { x: number; y: number; aim: number; color: number; life: number; reach: number; radius: number }[] = [];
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

    this.backdrop = new Backdrop(this.scene, this.tex.spark);
    this.scene.addChild(this.world);
    const layer = () => this.world.addChild(new Container());
    this.flash.rect(0, 0, ARENA.w, ARENA.h).fill(0xffffff);
    this.flash.alpha = 0;
    this.app.stage.addChild(this.scene, this.flash);
    const [floor, fx, things, ships, dark, alerts, shots, over, text] = Array.from({ length: 9 }, layer) as [
      Container, Container, Container, Container, Container, Container, Container, Container, Container,
    ];
    this.place = new ArenaView(floor, over);
    this.surprises = new SurpriseView(floor, dark, over);
    this.twists = new TwistView(floor, dark, over);
    this.titans = new TitanView(fx, ships, over);
    fx.addChild(this.warnings);
    this.alertLayers = { light: fx, dark: alerts };
    this.pools = {
      spark: new SpritePool(fx, this.tex.spark),
      ring: new SpritePool(fx, this.tex.ring),
      line: new SpritePool(fx, this.tex.streak),
      mine: new SpritePool(things, this.tex.mine),
      heart: new SpritePool(ships, this.tex.heart),
      blade: new SpritePool(ships, this.tex.blade),
      core: new SpritePool(things, this.tex.core),
      orb: new SpritePool(things, this.tex.orb),
      streak: new SpritePool(shots, this.tex.streak),
      ball: new SpritePool(shots, this.tex.ball),
    };
    this.enemies = Object.fromEntries(ENEMY_IDS.map((id) => [
      id, new SpritePool(ships, this.tex.enemies[id], id === 'lurker' ? 'normal' : 'add'),
    ])) as Record<EnemyId, SpritePool>;
    this.ships = Object.fromEntries(SHIP_IDS.map((id) => [id, Object.fromEntries(
      SHIP_STYLES.map((style) => [style, new SpritePool(ships, this.tex.ships[id][style])]),
    )])) as Record<ShipId, Record<ShipStyle, SpritePool>>;
    this.drops = Object.fromEntries(DROP_IDS.map((id) => [id, new SpritePool(over, this.tex.drops[id])])) as Record<DropId, SpritePool>;
    text.addChild(this.bars);
    this.labelLayer = text;

    this.camera.attach(this.app, host);
  }
  private labelLayer!: Container;

  /** Puts on what you chose in the shop. */
  wear(wearing: Wallet['wearing']): void {
    this.wearing = wearing;
    COLOR.player = (wearing.colour && lookOf(wearing.colour).color) ?? FIRST_COLOR;
  }

  /** Call before each sim step, so frames can blend between ticks. */
  capture(game: Game): void {
    this.prev = {
      x: game.player.x,
      y: game.player.y,
      ghosts: new Map(game.ghosts.map((g) => [g, { x: g.x, y: g.y }])),
      twin: game.twin && { x: game.twin.x, y: game.twin.y },
    };
  }

  reset(game: Game): void {
    this.particles = [];
    for (const p of this.popups) p.text.destroy();
    this.popups = [];
    this.flashes = [];
    this.bannerLife = 0;
    this.static.left = 0;
    this.grown = 1;
    this.shake = 0;
    this.kick = { x: 0, y: 0, ship: 0 };
    this.due = [];
    this.closeUp.left = 0;
    this.flash.alpha = 0;
    this.backdrop.clear();
    this.show = null;
    this.capture(game);
    this.camera.follow(game.player);
  }

  /** Call after each sim step. */
  onEvents(game: Game, events: readonly GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          if (e.hostile) break;
          this.recoil(e.weapon ?? 'blaster', e.x, e.y, e.aim);
          if (e.weapon === 'shotgun') {
            this.shake = Math.max(this.shake, 4);
            this.backdrop.wave(e.x, e.y, 6);
          }
          break;
        case 'beam':
          this.flashes.push({ x: e.x, y: e.y, aim: e.aim, color: e.hostile ? COLOR.hurt : COLOR.player, life: 1, reach: e.reach, radius: e.radius });
          this.shake = Math.max(this.shake, e.charged ? 2.5 : 5);
          if (!e.hostile) this.recoil('beam', e.x, e.y, e.aim);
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
          this.backdrop.wave(e.x, e.y, e.kind === 'nova' ? 34 : 16);
          this.burst(e.x, e.y, COLOR.player, e.kind === 'nova' ? 60 : 24, e.kind === 'nova' ? 16 : 8);
          // Time stop reaches everything, and the others only say that they began.
          this.ring(e.x, e.y, COLOR.player, e.kind === 'nova' ? ULTIMATE.radius / RING_RADIUS : e.kind === 'stop' ? 14 : 1.6);
          if (e.kind !== 'nova') break;
          this.ring(e.x, e.y, 0xffffff, (ULTIMATE.radius * 0.6) / RING_RADIUS);
          this.shake = Math.max(this.shake, 16);
          break;
        case 'ultimateOver':
          this.ring(e.x, e.y, COLOR.player, 0.9);
          break;
        case 'streak':
          this.popup(game.player.x, game.player.y - 40, `Streak +${Math.round(e.bonus * 100)}%`, 0xffffff);
          break;
        case 'pressure':
          this.announce(game.boss ? 'The boss is losing patience: its bullets get faster' : 'Too slow! They get tougher', 3);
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
          this.backdrop.wave(e.x, e.y, 20);
          this.burst(e.x, e.y, 0xffffff, 40, 12);
          this.ring(e.x, e.y, 0xffffff, 2.5);
          this.announce('Stunned: double damage!', 1.6);
          this.shake = Math.max(this.shake, 18);
          break;
        case 'shadowRises':
          this.backdrop.wave(e.x, e.y, 30);
          this.burst(e.x, e.y, SHADOW_COLOR, 60, 12);
          this.ring(e.x, e.y, SHADOW_COLOR, 5);
          this.announce(
            `Your shadow repeats what you did ${BOSS.shadow.delay / 60} seconds ago.${game.mode.timed ? ` +${BOSS.shadow.extraTicks / 60} seconds!` : ''}`,
            4,
          );
          this.shake = Math.max(this.shake, 18);
          break;
        case 'bossPiece':
          this.backdrop.wave(e.x, e.y, 16);
          this.burst(e.x, e.y, ghostColor(e.round), 40, 11);
          this.ring(e.x, e.y, ghostColor(e.round), 1.8);
          this.shake = Math.max(this.shake, 10);
          break;
        case 'strike':
          this.ring(e.x, e.y, 0xffffff, 6);
          this.shake = Math.max(this.shake, 9);
          break;
        case 'bossExposed':
          this.backdrop.wave(e.x, e.y, 18);
          this.ring(e.x, e.y, COLOR.hurt, 3);
          this.announce('The heart is exposed!', 1.6);
          this.shake = Math.max(this.shake, 12);
          break;
        case 'bossKilled':
          this.bossDies(e.x, e.y);
          break;
        case 'nearMiss':
          this.burst(e.x, e.y, 0xffffff, 5, 3);
          break;
        case 'explosion': {
          const color = e.hostile ? COLOR.hurt : COLOR.player;
          this.burst(e.x, e.y, color, 26, 9);
          this.backdrop.wave(e.x, e.y, Math.min(26, e.radius / 6));
          this.ring(e.x, e.y, color, e.radius / RING_RADIUS);
          this.shake = Math.max(this.shake, 6);
          break;
        }
        case 'coreHit':
          this.hit(game, e.x, e.y, COLOR.core);
          break;
        case 'coreSmashed':
          this.burst(e.x, e.y, COLOR.core, 16, 5);
          this.ring(e.x, e.y, COLOR.core, 0.6);
          this.backdrop.wave(e.x, e.y, 7);
          this.shake = Math.max(this.shake, 3);
          break;
        case 'ghostHit':
          this.hit(game, e.x, e.y, ghostColor(e.round));
          break;
        case 'ghostKilled':
          this.burst(e.x, e.y, ghostColor(e.round), 34, 8);
          this.lines(e.x, e.y, 0xffffff, 8, 13, 0, Math.PI);
          this.backdrop.wave(e.x, e.y, 14);
          this.ring(e.x, e.y, ghostColor(e.round), 1.2);
          if (e.round > 0 && e.round === this.rival) this.popup(e.x, e.y - 34, 'Rival down!', 0xffffff);
          if (e.worth > 0) this.popup(e.x, e.y, `+${e.worth}`);
          this.shake = Math.max(this.shake, 8);
          break;
        case 'arrived':
          this.ring(e.x, e.y, ghostColor(e.round), 0.9);
          this.burst(e.x, e.y, ghostColor(e.round), 12, 4);
          break;
        case 'grabbed':
          this.ring(e.x, e.y, ENEMY_LOOKS.thief.color, 0.7);
          break;
        case 'stolen':
          this.popup(e.x, e.y, 'Stolen!', ENEMY_LOOKS.thief.color);
          break;
        case 'coreLost':
          this.burst(e.x, e.y, COLOR.hurt, 10, 4);
          break;
        case 'coreTaken':
          this.burst(e.x, e.y, ghostColor(game.laws.rival), 16, 5);
          this.ring(e.x, e.y, ghostColor(game.laws.rival), 0.6);
          break;
        case 'stunned':
          this.popup(e.x, e.y - 20, 'Stunned!', 0xffffff);
          break;
        case 'caught':
          this.ring(e.x, e.y, COLOR.player, 0.5);
          break;
        case 'shieldWorn':
          this.burst(e.x, e.y, 0xcfe2ff, 5, 4);
          break;
        case 'dropped':
          this.ring(e.x, e.y, DROPS[e.kind].color, 2.4);
          break;
        case 'powerUp':
          this.burst(e.x, e.y, DROPS[e.kind].color, 50, 13);
          this.ring(e.x, e.y, DROPS[e.kind].color, 3);
          this.announce(DROPS[e.kind].help, 2.6);
          this.shake = Math.max(this.shake, 12);
          break;
        case 'reach':
          this.ring(e.x, e.y, 0xffffff, GRAB.radius / RING_RADIUS);
          break;
        case 'caughtBullet':
          this.burst(e.x, e.y, 0xffffff, 14, 6);
          this.ring(e.x, e.y, COLOR.core, 0.5);
          break;
        case 'thrown':
          this.burst(e.x, e.y, COLOR.core, 16, 8);
          this.shake = Math.max(this.shake, 5);
          break;
        case 'turned':
          this.popup(e.x, e.y - 34, 'Turned! It fights for you next round', COLOR.player);
          this.ring(e.x, e.y, COLOR.player, 2.4);
          break;
        case 'surprise':
          this.announce(SURPRISES[e.kind].help, 2.6);
          this.ring(e.x, e.y, SURPRISES[e.kind].color, e.kind === 'bounty' ? 2 : 7);
          break;
        case 'bounty':
          this.popup(e.x, e.y - 34, `Bounty +${e.worth}`, SURPRISES.bounty.color);
          this.ring(e.x, e.y, SURPRISES.bounty.color, 2.6);
          break;
        case 'coreBurst':
          this.burst(e.x, e.y, SURPRISES[e.fake ? 'fakes' : 'rush'].color, 14, 6);
          break;
        case 'flip':
          this.announce('And back!', 1.4);
          this.shake = Math.max(this.shake, 8);
          break;
        case 'lightning':
          this.surprises.strike(e.x, e.y);
          this.shake = Math.max(this.shake, 4);
          break;
        case 'powerOver':
          this.ring(e.x, e.y, COLOR.player, 1.2);
          break;
        case 'shieldBroken': {
          const color = e.round === 0 ? COLOR.player : ghostColor(e.round);
          const plate = e.round === ownerOf('shielder');
          this.burst(e.x, e.y, plate ? 0xcfe2ff : color, plate ? 34 : 18, plate ? 9 : 6);
          this.ring(e.x, e.y, color, 1);
          this.shake = Math.max(this.shake, 5);
          break;
        }
        case 'shieldBack':
          this.ring(e.x, e.y, e.round === 0 ? COLOR.player : ghostColor(e.round), 0.8);
          break;
        case 'playerHit':
          this.backdrop.wave(e.x, e.y, 18);
          this.burst(e.x, e.y, COLOR.hurt, 30, 8);
          this.ring(e.x, e.y, COLOR.hurt, 1.5);
          this.shake = Math.max(this.shake, 14);
          if (game.player.hearts <= 0) this.lastBreath(e.x, e.y);
          break;
      }
    }
    if (game.tick % 3 === 0) {
      for (const g of game.ghosts) {
        if (g.alive && g.npc?.kind !== 'lurker' && (g.role !== 'heart' && g.role !== 'titan' && (g.role !== 'self' || game.boss?.move === 'scatter'))) this.trail(g.x, g.y, g.ally > 0 ? COLOR.player : ghostColor(g.round));
      }
    }
    this.wake(game);
    this.powerTrail(game);
    if (game.player.dashTicks > 0) this.trail(game.player.x, game.player.y, COLOR.player);
  }

  /** Throws the view and your ship back, and sparks out of the muzzle. */
  private recoil(weapon: WeaponId, x: number, y: number, aim: number): void {
    const { view, ship, sparks, speed, half } = RECOIL[weapon];
    const a = (aim / 1024) * Math.PI * 2;
    // A new shot starts the jump again. They never add up to more than one.
    this.kick = { x: -Math.cos(a) * view, y: -Math.sin(a) * view, ship };
    if (weapon === 'blaster') this.spray(x, y, COLOR.player, sparks, speed, a, half);
    else this.lines(x, y, COLOR.player, sparks, speed, a, half);
    this.add({ x, y, vx: 0, vy: 0, life: weapon === 'blaster' ? 4 : 7, size: weapon === 'blaster' ? 1.6 : 4, color: 0xffffff, shape: 'spark' });
  }

  /** Something you shot at takes a hit, and it looks like what you hit it with. */
  private hit(game: Game, x: number, y: number, color: number): void {
    const { player: p, weapon } = game;
    const away = Math.atan2(y - p.y, x - p.x);
    this.add({ x, y, vx: 0, vy: 0, life: 6, size: 2.6, color: 0xffffff, shape: 'spark' });
    if (weapon === 'shotgun') {
      // Everything flies on in the direction of the shot.
      this.spray(x, y, color, 9, 12, away, 0.6);
      this.lines(x, y, 0xffffff, 3, 14, away, 0.4);
      this.shake = Math.max(this.shake, 3);
    } else if (weapon === 'beam') {
      this.lines(x, y, color, 6, 11, away, 0.16);
      this.ring(x, y, 0xffffff, 0.45);
    } else if (weapon === 'blade') {
      // Two cuts.
      for (const turn of [away + 1.2, away + 2.1]) this.add({ x, y, vx: 0, vy: 0, life: 12, size: 3.2, color: 0xffffff, shape: 'line', turn });
      this.spray(x, y, color, 5, 6, away + Math.PI / 2, 1.5);
    } else this.lines(x, y, color, 4, 8, away + Math.PI, 0.9);
  }

  /** One blast after another, while time nearly stands still. */
  private bossDies(x: number, y: number): void {
    const blast = (bx: number, by: number, big: number) => {
      for (const color of [COLOR.hurt, COLOR.core, 0xffffff]) this.burst(bx, by, color, Math.round(34 * big), 14 * big);
      this.lines(bx, by, 0xffffff, Math.round(14 * big), 22 * big, 0, Math.PI);
      this.ring(bx, by, COLOR.core, 4.5 * big);
      this.ring(bx, by, 0xffffff, 2.6 * big);
      this.backdrop.wave(bx, by, 30 * big);
      this.shake = Math.max(this.shake, 18 * big);
    };
    this.bannerLife = 0;
    blast(x, y, 1);
    this.flash.alpha = this.calm.matches ? 0 : 0.45;
    this.closeUp = { x, y, left: CLOSE_UP.seconds };
    this.due = BOSS_BLASTS.map(([left, away], i) => ({
      left,
      go: () => {
        const a = i * 2.4;
        blast(x + Math.cos(a) * away, y + Math.sin(a) * away, i === BOSS_BLASTS.length - 1 ? 1.5 : 0.6);
      },
    }));
  }

  /** The trail you wear. */
  private wake(game: Game): void {
    const { trail } = this.wearing;
    const { x, y } = game.player;
    if (!trail || (x === this.prev.x && y === this.prev.y)) return;
    if (trail === 'comet') {
      this.add({ x, y, vx: 0, vy: 0, life: 38, size: 1.15, color: COLOR.player, shape: 'spark' });
      return;
    }
    if (game.tick % 2) return;
    const drift = () => (Math.random() - 0.5) * 1.6;
    this.add({
      x: x + drift() * 6, y: y + drift() * 6, vx: drift(), vy: drift(), life: 40 + Math.random() * 30,
      size: 0.35 + Math.random() * 0.4, color: game.tick % 6 ? COLOR.player : 0xffffff, shape: 'spark',
    });
  }

  /** The death effect you wear. */
  private lastBreath(x: number, y: number): void {
    if (this.wearing.death === 'glitch') this.static = { x, y, left: GLITCH_SECONDS };
    if (this.wearing.death !== 'supernova') return;
    for (const [color, count, speed] of [[COLOR.player, 90, 22], [0xffffff, 60, 14], [COLOR.core, 40, 9]] as const) {
      this.burst(x, y, color, count, speed);
    }
    for (const [color, size] of [[COLOR.player, 9], [0xffffff, 6], [COLOR.core, 3]] as const) this.ring(x, y, color, size);
    this.shake = Math.max(this.shake, 30);
  }

  private drawStatic(dt: number): void {
    const s = this.static;
    if (s.left <= 0) return;
    s.left -= dt;
    const k = Math.max(0, s.left / GLITCH_SECONDS);
    for (let i = 0; i < 16; i++) {
      const w = 12 + Math.random() * 60 * (1.4 - k);
      const y = s.y + (i - 8) * 5;
      const x = s.x + (Math.random() - 0.5) * 90 * (1.2 - k) - w / 2;
      this.bars.rect(x, y, w, 3).fill({ color: [COLOR.player, 0xffffff, COLOR.hurt][i % 3]!, alpha: 0.9 * k });
    }
  }

  /** The effect you wear around your ship. */
  private drawEffect(x: number, y: number, time: number): void {
    const { effect } = this.wearing;
    if (effect === 'pulsar') {
      for (const phase of [0, 0.5]) {
        const k = (time / 50 + phase) % 1;
        const s = this.pools.ring.next();
        s.position.set(x, y);
        s.scale.set(0.12 + 0.36 * k);
        s.alpha = 0.6 * (1 - k);
        s.tint = COLOR.player;
      }
    } else if (effect === 'crown') {
      const points: number[] = [];
      for (let i = 0; i < 16; i++) {
        const a = time / 60 + (i * Math.PI) / 8;
        const r = i % 2 ? 23 : 29;
        points.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      this.bars.poly(points).stroke({ width: 2, color: COLOR.core, alpha: 0.85 });
    } else if (effect === 'constellation') {
      for (let i = 0; i < 8; i++) {
        const a = time / 70 + (i * Math.PI) / 4;
        this.bars.circle(x + Math.cos(a) * 28, y + Math.sin(a) * 28, 1.8 + Math.sin(time / 12 + i * 2) * 0.7)
          .fill({ color: 0xffffff, alpha: 0.95 });
      }
    }
  }

  /** dt runs slow in slow motion, realDt never does. alpha: how far we are between the previous tick and the current one, 0 to 1. */
  draw(game: Game, alpha: number, dt: number, realDt = dt): void {
    // Paused: nothing goes on, not even a boss that is blowing up.
    if (dt > 0) {
      for (const d of this.due) d.left -= realDt;
      const now = this.due.filter((d) => d.left <= 0);
      this.due = this.due.filter((d) => d.left > 0);
      for (const d of now) d.go();
      this.closeUp.left = Math.max(0, this.closeUp.left - realDt);
    }
    const mix = (a: number, b: number) => a + (b - a) * alpha;
    const place = (g: Ghost) => {
      const from = this.prev.ghosts.get(g) ?? g;
      // Whoever went through a wormhole did not fly there.
      const far = Math.abs(from.x - g.x) + Math.abs(from.y - g.y) > LEAP;
      return far ? { x: g.x, y: g.y } : { x: mix(from.x, g.x), y: mix(from.y, g.y) };
    };
    const pools = [
      ...Object.values(this.pools), ...Object.values(this.enemies), ...Object.values(this.drops),
      ...Object.values(this.ships).flatMap((styles) => Object.values(styles)),
    ];
    pools.forEach((p) => p.begin());
    const time = game.tick + alpha;

    this.drawParticles(dt);
    this.drawPopups(dt);

    for (const c of game.cores) {
      if (c.fake !== undefined) continue;
      const s = (c.team === 1 ? this.pools.orb : this.pools.core).next();
      const grow = Math.min(1, (time - c.bornTick) / 10 + (game.tick === 0 ? 1 : 0.2));
      s.position.set(c.x, c.y);
      s.rotation = Math.sin((time + c.x) / 40) * 0.25;
      s.scale.set((grow * (1 + Math.sin((time + c.y) / 12) * 0.06)) / 2);
      s.tint = c.hp <= CORE.hp / 2 ? 0xffffff : c.team === 1 ? TWIN_COLOR : c.team === 0 ? COLOR.player : COLOR.core;
    }

    this.drawBombs(game);
    // Behind the ships, but never lost in the dark.
    const alerts = game.twists.some((t) => t.id === 'blackout') ? this.alertLayers.dark : this.alertLayers.light;
    if (this.warnings.parent !== alerts) alerts.addChild(this.warnings, ...(this.banner ? [this.banner] : []));
    this.drawBossWarnings(game);
    this.drawBeams(game, dt);
    this.drawDrop(game.drops.lying, time);

    // Blade angles match where the last step tested them, blended like positions are.
    const ghostBlades = Math.max(0, game.ghostTime - game.rate * (2 - alpha));
    const ownBlades = Math.max(0, game.tick - 2 + alpha);

    this.bars.clear();
    this.drawStatic(realDt);
    if (game.decoy) this.drawDecoy(game, game.decoy, time);
    // There can be fewer ghosts than last time, after erasing one or starting over.
    for (const l of this.labels.slice(game.ghosts.length)) l.visible = false;
    const stormy = game.surprises?.kind === 'storm';
    const raging = game.surprises?.kind === 'rage';
    game.ghosts.forEach((g, i) => {
      const label = this.label(i);
      const rival = g.round > 0 && g.round === this.rival && (g.role === 'ghost' || g.role === 'self');
      const name = rival ? `Rival ${g.round}` : labelOf(g.round, this.met);
      const seen = game.sees(g.x, g.y);
      label.visible = g.alive && name !== '' && seen && this.show === null;
      if (g.role === 'titan') label.visible = false;
      if (!g.alive || g.role === 'titan') return;
      // In a storm not even their eyes show.
      if (!seen && stormy) return;
      const { x, y } = place(g);
      if (g.role === 'heart') {
        this.drawHeart(g, x, y, time, game.bossStunned);
        if (!seen) this.bars.circle(x, y, 9 + Math.sin(time / 10) * 2).fill({ color: COLOR.hurt });
        return;
      }
      const color = g.ally > 0 ? COLOR.player : ghostColor(g.round);
      if (label.text !== name) label.text = name;
      label.tint = color;
      label.position.set(x, y - 36);
      if (g.friend) this.bars.circle(x, y, g.radius + 12).stroke({ width: 3, color: COLOR.player, alpha: 0.95 });
      else if (g.ally > 0) this.drawAlly(g, x, y, time);
      if (raging && g.ally === 0 && !g.shielded) this.drawRage(x, y, time, SURPRISES.rage.color);
      if (g.npc) {
        this.drawEnemy(g, x, y, time, seen);
        return;
      }
      const { ghosts: worn } = this.wearing;
      const style = (g.role === 'ghost' || g.role === 'self') && (worn === 'hollow' || worn === 'wisp') ? worn : 'plain';
      const s = this.ships[g.track?.ship ?? game.model.id][style].next();
      s.position.set(x, y);
      s.rotation = (g.aim / 1024) * Math.PI * 2;
      s.scale.set(0.5);
      s.tint = color;
      // In a boss round, the bright one is the one attacking.
      const resting = g.role === 'self' && game.boss?.move === 'turns' && game.boss.active !== g;
      s.alpha = g.dashing || g.flying ? 0.35 : resting ? 0.55 : 1;
      if (!seen) {
        // Only its eyes show in the dark.
        for (const side of [-1, 1]) this.bars.circle(x + side * 6, y - 2, 3).fill({ color });
        return;
      }
      if (rival) this.drawRival(x, y, time, color);
      if (g.role === 'self' && game.bossStunned) s.rotation += Math.sin(time / 2) * 0.4;
      const wide = g.role === 'shadow' ? 80 : 32;
      this.bars.rect(x - wide / 2, y - 26, wide, 4).fill({ color: COLOR.dim });
      this.bars.rect(x - wide / 2, y - 26, (wide * g.hp) / g.maxHp, 4).fill({ color });
      // Nothing you do to an echo sticks.
      if (g.guard || (g.role === 'double' && g.shielded)) this.drawGuard(x, y, color);
      if (g.rage > 0) this.drawRage(x, y, time, COLOR.hurt);
      this.drawBlades(g, x, y, ghostBlades, COLOR.hurt);
    });

    const p = game.player;
    const ships: { x: number; y: number }[] = [];
    if (game.status !== 'dead') {
      const x = mix(this.prev.x, p.x);
      const y = mix(this.prev.y, p.y);
      const { power } = game.drops;
      const size = power?.kind === 'giant' ? DROP.giant.radius / PLAYER.radius : 1;
      this.grown += (size - this.grown) * Math.min(1, realDt * 9);
      const s = this.ships[game.model.id].plain.next();
      const facing = (p.aim / 1024) * Math.PI * 2;
      s.position.set(x - Math.cos(facing) * this.kick.ship, y - Math.sin(facing) * this.kick.ship);
      s.rotation = facing;
      s.scale.set(0.55 * this.grown);
      s.tint = COLOR.player;
      const blinking = game.tick > 0 && p.invuln > 0 && p.dashTicks === 0 && !game.stopped && size === 1 && game.tick % 10 < 5;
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
      this.drawEffect(x, y, time);
      if (power) this.drawPower(power, x, y, time, p.heat > 0 ? p.aim : null);
      if (p.guard) this.drawGuard(x, y, COLOR.player);
      if (p.rage > 0) this.drawRage(x, y, time, COLOR.core);
      this.drawBlades(p, x, y, ownBlades, COLOR.player);
      this.drawHands(game, x, y, time);
      if (p.wind > 0) this.drawWind(p, x, y);
      ships.push({ x, y });
      const { twin } = game;
      if (twin) {
        const from = this.prev.twin ?? twin;
        const other = { x: mix(from.x, twin.x), y: mix(from.y, twin.y) };
        const t = this.ships[game.model.id].plain.next();
        t.position.set(other.x, other.y);
        t.rotation = (twin.aim / 1024) * Math.PI * 2;
        t.scale.set(0.55);
        t.tint = TWIN_COLOR;
        t.alpha = s.alpha;
        this.bars.circle(other.x, other.y, 20).stroke({ width: 1.5, color: TWIN_COLOR, alpha: 0.7 });
        ships.push(other);
      }
      if (p.dashCooldown > 0) {
        const ready = 1 - p.dashCooldown / PLAYER.dashCooldown;
        this.bars.rect(x - 14, y + 22, 28, 3).fill({ color: COLOR.dim });
        this.bars.rect(x - 14, y + 22, 28 * ready, 3).fill({ color: COLOR.player });
      }
    }

    for (const b of game.bullets) {
      const s = (b.blade ? this.pools.blade : b.hostile ? this.pools.ball : this.pools.streak).next();
      const behind = (1 - alpha) * (b.hostile ? game.rate : game.ownRate);
      s.position.set(b.x - b.vx * behind, b.y - b.vy * behind);
      s.rotation = b.blade ? time / 3 : (b.aim / 1024) * Math.PI * 2;
      s.scale.set((0.5 * b.radius) / (b.blade ? UPGRADE.orbital.radius : BULLET.radius + (b.hostile ? 0 : BULLET.wider)));
      s.tint = b.blade && b.hostile ? COLOR.hurt : b.hostile ? bulletColor(b.owner)
        : b.wild ? COLOR.hurt : b.thrown ? COLOR.core : b.twin ? TWIN_COLOR : COLOR.player;
      // Fade at the end of the range, but keep hostile shots readable.
      s.alpha = Math.max(b.hostile ? 0.6 : 0.2, Math.min(1, (b.ticksLeft * Math.abs(BULLET.speed)) / 60));
      if (stormy && b.hostile && !game.sees(b.x, b.y)) s.alpha *= 0.3;
    }

    this.place.draw(game, time);
    this.surprises.draw(game, time, ships.length ? ships : [p], place);
    this.titans.draw(game, time, place);
    this.twists.draw(game, time, ships.length ? ships : [p], place);
    pools.forEach((pool) => pool.end());

    this.backdrop.danger = !!game.boss;
    if (this.show === null) {
      for (const c of game.cores) if (c.fake === undefined) this.camera.pointAt(this.bars, c, COLOR.core);
      // Those in the dark must not give themselves away.
      for (const g of game.ghosts) if (g.alive && game.sees(g.x, g.y)) this.camera.pointAt(this.bars, g, g.round > 0 ? ghostColor(g.round) : COLOR.hurt);
    }
    this.finish(dt, realDt, { x: mix(this.prev.x, game.player.x), y: mix(this.prev.y, game.player.y) });
  }

  /** Only the floor, while there is nothing to show on it. */
  idle(dt: number): void {
    this.show = 0;
    this.finish(dt, dt, { x: ARENA.w / 2, y: ARENA.h / 2 });
  }

  private finish(dt: number, realDt: number, at: { x: number; y: number }): void {
    this.world.alpha = this.show ?? 1;
    this.world.visible = this.world.alpha > 0;
    this.camera.follow(at, realDt);
    this.camera.apply(this.app);
    this.drawBanner();
    this.backdrop.draw(dt, at);
    this.shake *= Math.pow(0.001, realDt);
    const back = Math.exp(-realDt * 15);
    this.kick.x *= back;
    this.kick.y *= back;
    this.kick.ship *= back;
    this.flash.alpha *= Math.exp(-realDt * 7);
    const still = !this.shakes || this.calm.matches || this.show !== null;
    const amount = still || this.shake < 0.2 ? 0 : this.shake;
    const { x, y, left } = this.closeUp;
    // In quickly, out slowly.
    const k = 1 - left / CLOSE_UP.seconds;
    const zoom = still || left <= 0 ? 0 : CLOSE_UP.zoom * Math.min(1, k * 6) * Math.min(1, (1 - k) * 2.2) ** 2;
    this.scene.scale.set(1 + zoom);
    this.scene.position.set(
      -x * zoom + (Math.random() - 0.5) * amount + (still ? 0 : this.kick.x),
      -y * zoom + (Math.random() - 0.5) * amount + (still ? 0 : this.kick.y),
    );
    this.app.render();
  }

  /** How far you reach while you do, and what you hold. */
  private drawHands({ hands }: Game, x: number, y: number, time: number): void {
    if (hands.open > 0) {
      this.bars.circle(x, y, GRAB.radius).fill({ color: 0xffffff, alpha: 0.07 }).stroke({ width: 2.5, color: 0xffffff, alpha: 0.8 });
    }
    if (!hands.holding) return;
    hands.held.forEach((owner, i) => {
      const a = time / 7 + (i * Math.PI * 2) / hands.held.length;
      const s = this.pools.ball.next();
      s.position.set(x + Math.cos(a) * 27, y + Math.sin(a) * 27);
      s.rotation = 0;
      s.scale.set(0.85);
      s.alpha = 1;
      s.tint = bulletColor(owner);
    });
    this.bars.moveTo(x, y - 38).arc(x, y, 38, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * hands.left) / GRAB.hold)
      .stroke({ width: 3, color: COLOR.core, alpha: 0.9 });
  }

  /** A Charge beam gathering strength: a line that gets brighter the more it will do. */
  private drawWind(p: Game['player'], x: number, y: number): void {
    const k = Math.min(1, p.wind / WEAPON.beam.full);
    const a = (p.aim / 1024) * Math.PI * 2;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const reach = p.build.range;
    this.warnings.moveTo(x + dx * 20, y + dy * 20).lineTo(x + dx * reach, y + dy * reach)
      .stroke({ width: 1 + 3 * k, color: COLOR.player, alpha: 0.12 + 0.3 * k * k });
    this.bars.circle(x + dx * 24, y + dy * 24, 2 + 7 * k).fill({ color: k === 1 ? 0xffffff : COLOR.player, alpha: 0.9 });
  }

  /** Something wild to pick up, how long it will lie there, and what it is. */
  private drawDrop(drop: Game['drops']['lying'], time: number): void {
    if (this.dropLabel) this.dropLabel.visible = drop !== null;
    if (!drop) return;
    const { x, y, kind, left } = drop;
    const { color, name } = DROPS[kind];
    this.dropLabel ??= this.makeText('', 16);
    this.dropLabel.visible = true;
    if (this.dropLabel.text !== name) this.dropLabel.text = name;
    this.dropLabel.tint = color;
    this.dropLabel.position.set(x, y - 42);
    const wave = (time % 50) / 50;
    this.warnings.circle(x, y, 26).fill({ color, alpha: 0.14 }).circle(x, y, 26 + wave * 40).stroke({ width: 2, color, alpha: 0.7 * (1 - wave) })
      .moveTo(x, y - 27).arc(x, y, 27, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * left) / DROP.life).stroke({ width: 3, color, alpha: 0.95 });
    if (left < DROP.blinks && time % 12 < 5) return;
    const s = this.drops[kind].next();
    s.position.set(x, y);
    s.scale.set(0.5 + Math.sin(time / 8) * 0.04);
    s.tint = color;
  }

  /** What you picked up, and how much is left of it. firing: where to, if you are shooting. */
  private drawPower({ kind, left }: { kind: DropId; left: number }, x: number, y: number, time: number, firing: number | null): void {
    const { color } = DROPS[kind];
    const r = 30 * (kind === 'giant' ? this.grown * 0.62 : 1) + 4;
    // It blinks before it is over.
    if (left > DROP.blinks || time % 14 < 8) {
      this.bars.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * left) / DROP.lasts)
        .stroke({ width: 4, color, alpha: 0.95 });
    }
    if (kind !== 'flame' || firing === null) return;
    const a = (firing / 1024) * Math.PI * 2;
    const half = (DROP.flame.half / 1024) * Math.PI * 2;
    this.warnings.moveTo(x, y).arc(x, y, DROP.flame.reach, a - half, a + half).lineTo(x, y).fill({ color, alpha: 0.13 });
  }

  /** What a power leaves behind on its way. */
  private powerTrail(game: Game): void {
    const { player: p, drops: { power } } = game;
    if (power?.kind === 'speed') this.add({ x: p.x, y: p.y, vx: 0, vy: 0, life: 20, size: 1.5, color: COLOR.player, shape: 'spark' });
    if (power?.kind !== 'flame' || p.heat === 0) return;
    const { half } = DROP.flame;
    for (let i = 0; i < 6; i++) {
      const a = ((p.aim + (Math.random() - 0.5) * 2 * half) / 1024) * Math.PI * 2;
      const v = 11 + Math.random() * 11;
      this.add({
        x: p.x + Math.cos(a) * 18, y: p.y + Math.sin(a) * 18, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 16 + Math.random() * 10, size: 1.3 + Math.random() * 1.6, color: [0xff4a1c, 0xff8a2f, 0xffd166][i % 3]!, shape: 'spark',
      });
    }
  }

  private drawEnemy(g: Ghost, x: number, y: number, time: number, seen: boolean): void {
    const { kind, small, phase, carrying, tough } = g.npc!;
    const look = ENEMY_LOOKS[kind];
    const s = this.enemies[kind].next();
    const size = g.radius / ENEMIES[small ? 'chaser' : kind].radius;
    s.position.set(x, y);
    s.scale.set(size / 2);
    s.rotation = look.turns !== null ? (g.aim / 1024) * Math.PI * 2 : 0;
    s.tint = kind === 'lurker' ? 0xffffff : g.ally > 0 ? COLOR.player : look.color;
    s.alpha = 1;
    if (kind === 'lurker') {
      // Hidden: little more than a pair of eyes. It rears up before it lunges.
      s.alpha = phase === 'roam' ? 0.7 : 1;
      if (phase === 'aim') s.scale.set(0.5 + Math.abs(Math.sin(time / 3)) * 0.12);
    }
    if (kind === 'shielder' && phase === 'stunned') s.rotation = Math.sin(time / 3) * 0.35;
    if (kind === 'hunter') {
      s.scale.set(0.58 + Math.sin(time / 6) * 0.03);
      if (phase === 'stunned') {
        s.alpha = 0.45;
        s.rotation = Math.sin(time / 3) * 0.3;
      }
    }
    if (carrying === 'core') {
      const c = this.pools.core.next();
      c.position.set(x, y - 24);
      c.rotation = 0;
      c.scale.set(0.34);
      c.alpha = 1;
      c.tint = COLOR.core;
    }
    if (!seen) return;
    if (g.hp < g.maxHp) {
      this.bars.rect(x - 16, y + g.radius + 10, 32, 4).fill({ color: COLOR.dim });
      this.bars.rect(x - 16, y + g.radius + 10, (32 * g.hp) / g.maxHp, 4).fill({ color: look.color });
    }
    // One pip for every two steps, so you can see how tough the tougher ones are.
    const pips = Math.min(5, Math.floor(tough / 2));
    for (let i = 0; i < pips && !small; i++) {
      this.bars.circle(x + (i - (pips - 1) / 2) * 7, y + g.radius + 18, 2).fill({ color: look.color });
    }
  }

  /** Someone on your side for now: ringed in your colour, and the ring runs out. */
  private drawAlly(g: Ghost, x: number, y: number, time: number): void {
    const left = g.ally / ULTIMATE.betrayal.ticks;
    // It blinks before it turns on you again.
    if (g.ally < 50 && Math.sin(time) < 0) return;
    const r = g.radius + 12;
    this.bars.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left)
      .stroke({ width: 3, color: COLOR.player, alpha: 0.95 });
  }

  /** The fake you, and how long it lasts. */
  private drawDecoy(game: Game, { x, y }: { x: number; y: number }, time: number): void {
    const left = game.ultimateLeft / ULTIMATE.decoy.ticks;
    const s = this.ships[game.model.id].plain.next();
    s.position.set(x, y);
    s.rotation = time / 9;
    s.scale.set(0.55 + Math.sin(time / 4) * 0.05);
    s.alpha = 0.75;
    s.tint = COLOR.player;
    this.bars.moveTo(x, y - 30).arc(x, y, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left)
      .stroke({ width: 3, color: COLOR.player, alpha: 0.9 });
    // How far it will reach when it blows up, once that is close.
    if (left < 0.3) this.bars.circle(x, y, ULTIMATE.decoy.blast).stroke({ width: 2, color: COLOR.player, alpha: 0.5 });
  }

  /** The line a charge will take, and where scattering ghosts are headed. */
  private drawBossWarnings(game: Game): void {
    const { boss } = game;
    if (!boss || boss.titan || boss.defeated || boss.shadow) return;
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
      for (const [i, g] of boss.selves.entries()) {
        if (!g.alive) continue;
        const { x, y } = boss.spots[i]!;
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

  /** The one you have a score to settle with. */
  private drawRival(x: number, y: number, time: number, color: number): void {
    for (let i = 0; i < 3; i++) {
      const a = time / 40 + (i * Math.PI * 2) / 3;
      this.bars.moveTo(x + Math.cos(a) * 24, y + Math.sin(a) * 24).arc(x, y, 24, a, a + 1.2);
    }
    this.bars.stroke({ width: 2.5, color, alpha: 0.9 });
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
    const line = ({ x, y, aim, reach }: Pick<Beam, 'x' | 'y' | 'aim' | 'reach'>, width: number, color: number, alpha: number) => {
      const a = (aim / 1024) * Math.PI * 2;
      this.warnings
        .moveTo(x, y).lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach)
        .stroke({ width, color, alpha });
    };
    const { ghostFuse } = COMBO.railgun;
    for (const b of game.beams) {
      const near = 1 - b.fuse / ghostFuse;
      line(b, b.radius * 2, COLOR.hurt, 0.1 + 0.2 * near);
      line(b, 2, COLOR.hurt, 0.5 + 0.5 * near);
    }
    for (const f of this.flashes) {
      line(f, f.radius * 2.4 * f.life, f.color, f.life * 0.7);
      line(f, f.radius * f.life, 0xffffff, f.life);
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
        const fading = !b.lasting && UPGRADE.mines.life - b.age < 45;
        const s = (b.lasting ? this.enemies.mine : this.pools.mine).next();
        s.position.set(b.x, b.y);
        s.scale.set(0.5);
        s.rotation = b.lasting ? 0 : Math.PI / 4;
        s.tint = b.lasting && b.age % 40 < 8 ? 0xffffff : color;
        if (b.homes) s.rotation += b.age / 8;
        s.alpha = !armed || fading ? 0.4 : 1;
        if (b.pulls && armed) {
          const wave = 1 - (b.age % 40) / 40;
          this.warnings.circle(b.x, b.y, UPGRADE.mines.pullRadius * wave).stroke({ width: 1, color, alpha: 0.5 * (1 - wave) });
        }
        if (hostile && armed && b.fuse === null && game.sees(b.x, b.y)) {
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
      const s = this.pools[q.shape].next();
      s.position.set(q.x, q.y);
      if (q.shape === 'line') {
        s.rotation = q.turn!;
        s.scale.set(q.size * left, 0.12 + 0.14 * left);
      } else s.scale.set(q.shape === 'ring' ? (q.size * (1 - left * left)) / 2 : (q.size * left) / 2);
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
  private popup(x: number, y: number, message: string, color: number = COLOR.core): void {
    if (this.show !== null) return;
    const text = this.makeText(message, 30);
    text.tint = color;
    const side = text.width / 2 + 10;
    text.position.set(Math.min(ARENA.w - side, Math.max(side, x)), Math.max(y, this.camera.view.y + 100));
    this.popups.push({ text, life: 1 });
  }

  /** One line under the timer, or near the bottom if you are at the top. Drawn behind the ships so it never hides them. */
  announce(message: string, seconds: number): void {
    if (this.show !== null) return;
    this.banner ??= this.makeText('', 24, this.warnings.parent!);
    this.banner.text = message;
    this.banner.tint = COLOR.core;
    this.bannerLow = this.prev.y < ARENA.h * 0.3;
    this.bannerLife = seconds;
  }

  /** It stays put on the screen while the view slides. */
  private drawBanner(): void {
    const { x, y, w, h } = this.camera.view;
    this.banner?.position.set(x + w / 2, this.bannerLow ? y + h - 130 : y + 112);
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
    this.spray(x, y, color, count, speed, 0, Math.PI);
  }

  /** A burst to one side: up to half an angle off the way it points. */
  private spray(x: number, y: number, color: number, count: number, speed: number, way: number, half: number): void {
    for (let i = 0; i < count; i++) {
      const a = way + (Math.random() - 0.5) * 2 * half;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.add({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 14 + Math.random() * 20, size: 0.6 + Math.random() * 0.7, color, shape: 'spark',
      });
    }
  }

  /** The same with streaks, for what is hard and fast. */
  private lines(x: number, y: number, color: number, count: number, speed: number, way: number, half: number): void {
    for (let i = 0; i < count; i++) {
      const turn = way + (Math.random() - 0.5) * 2 * half;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.add({
        x, y, vx: Math.cos(turn) * v, vy: Math.sin(turn) * v, life: 9 + Math.random() * 9, size: 0.5 + v / 22, color, shape: 'line', turn,
      });
    }
  }

  private ring(x: number, y: number, color: number, size: number): void {
    this.add({ x, y, vx: 0, vy: 0, life: 22, size, color, shape: 'ring' });
  }

  private trail(x: number, y: number, color: number): void {
    this.add({ x, y, vx: 0, vy: 0, life: 22, size: 0.9, color, shape: 'spark' });
  }
}
