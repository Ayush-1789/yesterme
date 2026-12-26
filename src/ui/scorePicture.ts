import { ARENA, ROUND } from '../config/balance';
import { ghostColor, css } from '../render/looks';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';
import { clockText, make, plural, points } from './dom';
import { causeOfDeath, modeName } from './summary';

const W = 1200;
const H = 630;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const COLORS = { back: '#05080f', card: '#0a0e1b', line: '#24304f', soft: '#9fb0d6', text: '#eef3ff', gold: '#ffd166', you: '#7df9ff', hurt: '#ff6b78', ghost: '#ff5fa2', good: '#8fe0a4' };

/** The flights of a run and its score, as one picture to show around. day: whose challenge it was. */
export function drawScore(game: Game, day: string | null, site: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.fillStyle = COLORS.back;
  c.fillRect(0, 0, W, H);

  // The arena, with everyone in it.
  const [px, py, pw] = [44, 104, 660];
  const scale = pw / ARENA.w;
  const ph = ARENA.h * scale;
  c.save();
  c.beginPath();
  c.roundRect(px, py, pw, ph, 10);
  c.fillStyle = COLORS.card;
  c.fill();
  c.clip();
  c.translate(px, py);
  c.scale(scale, scale);
  c.strokeStyle = COLORS.line;
  c.globalAlpha = 0.5;
  c.lineWidth = 1.5;
  c.beginPath();
  for (let x = 80; x < ARENA.w; x += 80) c.rect(x, -9, 0, ARENA.h + 18);
  for (let y = 80; y < ARENA.h; y += 80) c.rect(-9, y, ARENA.w + 18, 0);
  c.stroke();
  c.lineJoin = c.lineCap = 'round';
  const flight = (t: Readonly<Track>, from: number, ticks: number, color: string, width: number, alpha: number) => {
    c.beginPath();
    let last: [number, number] | null = null;
    for (let i = from; i < ticks; i += 6) {
      const at: [number, number] = [t.x[i]!, t.y[i]!];
      // Through a wormhole you do not fly in between.
      if (!last || Math.hypot(at[0] - last[0], at[1] - last[1]) > 160) c.moveTo(...at);
      else c.lineTo(...at);
      last = at;
    }
    for (const [w, a] of [[width * 4, 0.16], [width, 1]] as const) {
      c.globalAlpha = alpha * a;
      c.lineWidth = w;
      c.strokeStyle = color;
      c.stroke();
    }
  };
  const dead = game.status === 'dead';
  const killer = dead ? game.lastHurt?.owner : undefined;
  for (const t of game.tracks) flight(t, 0, ROUND.ticks, css(ghostColor(t.round)), 4, killer && killer > 0 && t.round !== killer ? 0.45 : 0.9);
  if (game.tick > 1) flight(game.path, Math.max(0, game.tick - ROUND.ticks), game.tick, COLORS.you, 6, 1);
  if (dead && game.lastHurt?.how !== 'time') {
    const { x, y } = game.player;
    c.globalAlpha = 1;
    c.strokeStyle = '#fff';
    c.lineWidth = 10;
    c.beginPath();
    for (const s of [-1, 1]) {
      c.moveTo(x - 22, y - 22 * s);
      c.lineTo(x + 22, y + 22 * s);
    }
    c.stroke();
  }
  c.restore();
  c.strokeStyle = COLORS.line;
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(px, py, pw, ph, 10);
  c.stroke();

  /** Shrinks what would not fit. Returns its width. */
  const write = (text: string, x: number, y: number, size: number, color: string, weight = 500, most = W - x - 44): number => {
    c.fillStyle = color;
    do c.font = `${weight} ${size--}px ${FONT}`;
    while (c.measureText(text).width > most && size > 12);
    c.fillText(text, x, y);
    return c.measureText(text).width;
  };
  const past = write('Yester', px, 70, 46, COLORS.ghost, 800);
  write('me', px + past, 70, 46, COLORS.you, 800);
  if (day) {
    c.textAlign = 'right';
    c.font = `600 24px ${FONT}`;
    c.fillStyle = COLORS.soft;
    c.fillText(`Daily challenge, ${day}`, W - 44, 68);
    c.textAlign = 'left';
  }

  const x = 744;
  write(`${modeName(game)} on ${game.difficulty.name}`, x, 134, 25, COLORS.soft);
  write(points(game.finalScore), x, 220, 88, COLORS.gold, 800);
  const [how, tone] = dead ? [causeOfDeath(game), COLORS.hurt] : game.won ? ['I outlived myself', COLORS.good] : ['Banked and walked away', COLORS.good];
  write(how.replace(/\byou\b/g, 'me').replace(/^You\b/, 'I').replace(/^Your\b/, 'My'), x, 268, 28, tone, 600);
  const facts: [string, string][] = [
    game.mode.timed ? ['Round reached', points(game.round)] : ['Bosses beaten', points(game.stats.bosses)],
    game.mode.id === 'rush' ? ['Clock', clockText(game.clock)] : ['Cores smashed', points(game.stats.cores)],
    [game.mode.id === 'classic' ? 'Ghosts killed' : 'Enemies killed', points(game.stats.ghosts)],
    ['Best near-miss streak', points(game.stats.streak)],
  ];
  facts.forEach(([name, value], i) => {
    const y = 330 + i * 46;
    c.fillStyle = COLORS.line;
    c.fillRect(x, y - 31, W - 44 - x, 1.5);
    write(name, x, y, 23, COLORS.soft);
    c.textAlign = 'right';
    c.font = `700 25px ${FONT}`;
    c.fillStyle = COLORS.text;
    c.fillText(value, W - 44, y);
    c.textAlign = 'left';
  });
  write(dead && game.mode.id === 'classic' ? `My last flight, among ${plural(game.tracks.length, 'ghost')} of me` : 'Every round, you fight everyone you’ve ever been.', px, 520, 23, COLORS.soft, 500, pw);
  c.fillStyle = COLORS.line;
  c.fillRect(44, 548, W - 88, 1.5);
  write('Can you beat me?', px, 594, 28, COLORS.text, 700);
  c.textAlign = 'right';
  c.font = `600 26px ${FONT}`;
  c.fillStyle = COLORS.you;
  c.fillText(site, W - 44, 594);
  c.textAlign = 'left';
  return canvas;
}

export const FILE_NAME = 'yesterme-score.png';

const toBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('No picture'))), 'image/png'));

/** True if it is on the clipboard now. */
export async function copyPicture(canvas: HTMLCanvasElement): Promise<boolean> {
  try {
    // Safari wants the promise itself, while the tap still counts.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas) })]);
    return true;
  } catch {
    return false;
  }
}

export async function savePicture(canvas: HTMLCanvasElement): Promise<void> {
  const url = URL.createObjectURL(await toBlob(canvas));
  const a = document.createElement('a');
  a.href = url;
  a.download = FILE_NAME;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Whether this device can hand a picture to another app. */
export const canSharePicture = (): boolean =>
  !!navigator.canShare?.({ files: [new File([], FILE_NAME, { type: 'image/png' })] });

export async function sharePicture(canvas: HTMLCanvasElement): Promise<void> {
  try {
    await navigator.share({ files: [new File([await toBlob(canvas)], FILE_NAME, { type: 'image/png' })] });
  } catch {
    // Closing the share sheet is a choice, not a mistake.
  }
}

export function picturePreview(canvas: HTMLCanvasElement): HTMLElement {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Your score as a picture');
  return make('div', 'score-picture', canvas);
}
