import { ARENA, ROUND } from '../config/balance';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';
import { plural, points } from './dom';


/** "Ghost 3 shot you", from the last thing that cost a heart. */
export function causeOfDeath(game: Game): string {
  const h = game.lastHurt;
  if (!h || h.how === 'time') return 'You ran out of time';
  const who = h.owner > 0 ? `Ghost ${h.owner}` : h.owner < 0 ? 'Your shadow' : 'The boss’s heart';
  switch (h.how) {
    case 'bullet': return `${who} shot you`;
    case 'touch': return `You flew into ${who.replace(/^(Your|The)/, (w) => w.toLowerCase())}`;
    case 'blade': return `${who}’s blade cut you`;
    case 'mine': return `${who}’s mine blew you up`;
    case 'beam': return `${who}’s railgun hit you`;
    case 'saws': return `${who}’s flying blade cut you`;
    case 'storm': return `${who}’s bullet storm hit you`;
    case 'blast': return `${who}’s blast dash caught you`;
    case 'ultimate': return `${who}’s ultimate caught you`;
  }
}

const NS = 'http://www.w3.org/2000/svg';

function line(track: Readonly<Track>, ticks: number, color: string, className: string): SVGPathElement {
  let d = '';
  for (let i = 0; i < ticks; i += 6) {
    d += `${i ? 'L' : 'M'}${Math.round(track.x[i]!)} ${Math.round(track.y[i]!)}`;
  }
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('stroke', color);
  path.setAttribute('class', className);
  return path;
}

/**
 * Every path your ghosts fly, on one picture. After a death, the ghost that got you
 * stands out, along with your own last flight and where it ended.
 */
function drawing(game: Game, ghostColor: (round: number) => string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${ARENA.w} ${ARENA.h}`);
  svg.setAttribute('aria-hidden', 'true');
  const dead = game.status === 'dead';
  const killer = dead && game.lastHurt?.how !== 'time' ? game.lastHurt?.owner : undefined;
  const pick = (t: Track) => (killer === undefined ? '' : t.round === killer ? 'killer' : 'dim');
  const tracks = [...game.tracks].sort((a, b) => Number(a.round === killer) - Number(b.round === killer));
  svg.append(...tracks.map((t) => line(t, ROUND.ticks, ghostColor(t.round), pick(t))));
  if (dead && game.tick > 1 && game.lastHurt?.how !== 'time') {
    const { x, y } = game.player;
    svg.append(line(game.path, game.tick, '#7df9ff', 'you'));
    const cross = document.createElementNS(NS, 'path');
    cross.setAttribute('d', `M${x - 24} ${y - 24}L${x + 24} ${y + 24}M${x + 24} ${y - 24}L${x - 24} ${y + 24}`);
    cross.setAttribute('class', 'cross');
    svg.append(cross);
  }
  return svg;
}

export interface RunResult {
  game: Game;
  /** Best score on this difficulty before this run. */
  best: number;
  practice: boolean;
  /** Somebody's score to beat, on the same seed. */
  target: number | null;
  /** Your day so far, this run included, if this was the daily challenge. */
  daily: { best: number; tries: number } | null;
  ghostColor: (round: number) => string;
}

export function summary({ game, best, practice, target, daily, ghostColor }: RunResult): HTMLElement {
  const root = document.createElement('div');
  root.className = 'summary';
  const add = (parent: HTMLElement, tag: string, className: string, text = '') => {
    const e = document.createElement(tag);
    e.className = className;
    e.textContent = text;
    parent.append(e);
    return e;
  };

  const picture = add(root, 'figure', 'summary-picture');
  picture.append(drawing(game, ghostColor));
  const dead = game.status === 'dead';
  const lived = dead && game.lastHurt?.how !== 'time';
  add(picture, 'figcaption', '', lived
    ? 'Your last flight, among the ghosts you made'
    : `Everyone you were: ${plural(game.tracks.length, 'ghost')}`);

  const side = add(root, 'div', 'summary-side');
  const final = game.finalScore;
  add(side, 'div', 'summary-label', `Score on ${game.difficulty.name}`);
  add(side, 'div', 'summary-score', points(final));
  if (dead) add(side, 'div', 'summary-note', `You keep a quarter of ${points(game.score)}`);
  const verdict = practice ? 'Practice run, not saved'
    : final === 0 && best === 0 ? 'No points this time'
    : final > best ? (best > 0 ? `New best! Up from ${points(best)}` : 'Your first best score!')
    : `${points(best - final)} short of your best`;
  add(side, 'div', final > best && !practice ? 'summary-verdict new' : 'summary-verdict', verdict);

  if (target !== null) {
    const ahead = final - target;
    add(side, 'div', ahead > 0 ? 'summary-verdict new' : 'summary-verdict',
      ahead > 0 ? `Challenge beaten by ${points(ahead)}!`
        : ahead === 0 ? 'Level with the challenge'
        : `${points(-ahead)} short of the challenge`);
  }
  if (daily) add(side, 'div', 'summary-verdict', `Today’s best: ${points(daily.best)} (try ${daily.tries})`);

  const { stats } = game;
  const top = stats.roundScores.reduce(
    (b, s, i) => ((s ?? 0) > b.score ? { score: s, round: i + 1 } : b), { score: 0, round: 0 },
  );
  const facts = add(side, 'dl', 'summary-facts');
  const fact = (name: string, value: string, tone = '') => {
    const row = add(facts, 'div', tone);
    add(row, 'dt', '', name);
    add(row, 'dd', '', value);
  };
  fact('Cores smashed', points(stats.cores), 'gold');
  fact('Ghosts killed', points(stats.ghosts), 'ghosts');
  fact('Near misses', points(stats.nearMisses), 'you');
  fact('Bosses beaten', points(stats.bosses), 'hurt');
  if (top.round) fact('Best round', `Round ${top.round}, ${points(top.score)}`);
  return root;
}

/** Plain text for a chat message. The link, if there is one, starts the same run. */
export function shareText(game: Game, link: string | null, day: string | null): string {
  const how = game.status === 'dead'
    ? `I fell in round ${game.round}. ${causeOfDeath(game).replace(/\byou\b/gi, (w) => (w === 'You' ? 'I' : 'me')).replace(/^Your/, 'My')}.`
    : game.won ? `I outlived myself and banked it after round ${game.round}.`
    : `I banked it after round ${game.round}.`;
  const lines = [
    day ? `Yesterme daily challenge, ${day}` : 'Yesterme',
    how,
    `Score ${points(game.finalScore)} on ${game.difficulty.name}, ${plural(game.stats.cores, 'core')}, ${plural(game.stats.ghosts, 'ghost')} killed`,
    link ? 'Can you beat me? Same cores and same first upgrades:' : 'Can you beat me?',
  ];
  if (link) lines.push(link);
  return lines.join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Embedded pages are often denied the clipboard API, but not this older way.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
