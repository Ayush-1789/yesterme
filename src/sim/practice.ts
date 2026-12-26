import { ARENA, CORE, GHOST, PLAYER, ULTIMATE } from '../config/balance';
import { createTrack, type Track } from '../replay/track';
import { Game, type Bullet } from './game';

export type Lesson = 'move' | 'shoot' | 'dash' | 'record' | 'ghost' | 'ultimate' | 'done';

export const LESSONS: readonly Lesson[] = [
  'move', 'shoot', 'dash', 'record', 'ghost', 'ultimate', 'done',
];

export const PRACTICE = {
  moveDistance: 450,
  cores: 3,
  recordTicks: 8 * 60,
  /** A wall of bullets with gaps too small to fit through. */
  wallSpacing: 34,
  wallPause: 70,
  /** Cores stay below the instructions. */
  textBottom: 150,
  /** Tougher than a real ghost, so you get to watch yourself for a moment. */
  ghostHp: GHOST.hp * 2,
  /** Time to enjoy the ultimate before the tutorial ends. */
  outroTicks: 75,
} as const;

/**
 * The tutorial: the real rules, with no clock and no way to lose. Each lesson ends
 * when you have done the thing it teaches. Your recording becomes your first ghost.
 */
export class Practice extends Game {
  lesson: Lesson = 'move';
  /** Times the wall has hit you, so the hint can change. */
  wallHits = 0;
  private moved = 0;
  private wall: Bullet | null = null;
  private wallIn: number = PRACTICE.wallPause;
  private wallClean = true;
  private outro: number = PRACTICE.outroTicks;
  private take: Track | null = null;

  /** Seconds left while recording, otherwise 0. */
  get recordingLeft(): number {
    return this.lesson === 'record' ? Math.ceil((PRACTICE.recordTicks - this.tick) / 60) : 0;
  }

  override step(cmd: number): void {
    const { x, y } = this.player;
    super.step(cmd);
    this.player.hearts = PLAYER.hearts;
    const happened = (type: string) => this.events.some((e) => e.type === type);

    switch (this.lesson) {
      case 'move':
        this.moved += Math.abs(this.player.x - x) + Math.abs(this.player.y - y);
        if (this.moved >= PRACTICE.moveDistance) this.begin('shoot');
        break;
      case 'shoot':
        if (this.progress >= PRACTICE.cores) this.begin('dash');
        break;
      case 'dash':
        this.stepWall(happened('playerHit'));
        break;
      case 'record':
        if (this.tick >= PRACTICE.recordTicks) {
          const from = this.recording;
          this.take = createTrack(1, from.x.length, []);
          for (const key of ['x', 'y', 'aim', 'flags'] as const) this.take[key].set(from[key]);
          this.begin('ghost');
        }
        break;
      case 'ghost':
        if (happened('ghostKilled')) this.begin('ultimate');
        break;
      case 'ultimate':
        if (this.charge < ULTIMATE.charge && --this.outro <= 0) this.begin('done');
        break;
      case 'done':
        break;
    }
    if (this.ghostTime >= PRACTICE.recordTicks) this.rewindGhost();
  }

  protected override get hasDrops(): boolean {
    return false;
  }

  protected override get opens(): boolean {
    return false;
  }

  protected override get canGrab(): boolean {
    return false;
  }

  /** The clock never runs out here: it starts over. */
  protected override endRound(): void {
    this.tick = 0;
    for (const c of this.cores) c.bornTick = 0;
  }

  override spawnCore(): void {
    // Also called while Game is still being constructed, before lesson is set.
    if (this.lesson !== 'shoot' && this.lesson !== 'record') return;
    super.spawnCore();
    const c = this.cores[this.cores.length - 1]!;
    c.y = Math.max(c.y, PRACTICE.textBottom);
  }

  private begin(lesson: Lesson): void {
    this.lesson = lesson;
    this.tick = 0;
    this.progress = 0;
    this.cores = [];
    this.bullets = [];
    this.ghosts = [];
    if (lesson === 'shoot' || lesson === 'record') {
      for (let i = 0; i < CORE.onScreen; i++) this.spawnCore();
    }
    if ((lesson === 'ghost' || lesson === 'ultimate') && this.take) {
      this.ghosts = [this.createGhost('ghost', this.take, GHOST.radius, PRACTICE.ghostHp)];
      this.rewindGhost();
      this.player.invuln = PLAYER.startInvulnTicks * 2;
      // Start far away, as in a real round, so you see it before you meet it.
      if (lesson === 'ghost') [this.player.x, this.player.y] = this.safestSpawn();
    }
    if (lesson === 'ultimate') this.charge = ULTIMATE.charge;
  }

  private rewindGhost(): void {
    this.ghostTime = 0;
    this.lastTrackTick = -1;
  }

  private stepWall(hit: boolean): void {
    if (hit) {
      this.wallHits++;
      this.wallClean = false;
    }
    if (!this.wall) {
      if (--this.wallIn <= 0) this.sendWall();
      return;
    }
    const passed = (this.wall.x - this.player.x) * this.wall.vx > 0
      && Math.abs(this.wall.x - this.player.x) > 40;
    if (passed && this.wallClean) this.begin('record');
    else if (!this.bullets.includes(this.wall)) {
      this.wall = null;
      this.wallIn = PRACTICE.wallPause;
    }
  }

  /** Comes from the far side, so there is time to see it. */
  private sendWall(): void {
    const fromLeft = this.player.x > ARENA.w / 2;
    this.bullets = [];
    for (let y = PRACTICE.wallSpacing / 2; y < ARENA.h; y += PRACTICE.wallSpacing) {
      this.addBullet(fromLeft ? 1 : ARENA.w - 1, y, fromLeft ? 0 : 512, {
        hostile: true, owner: 1, range: ARENA.w,
      });
    }
    this.wall = this.bullets[0]!;
    this.wallClean = true;
    this.player.invuln = 0;
  }
}
