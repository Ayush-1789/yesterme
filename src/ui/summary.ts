import { ARENA, ROUND } from '../config/balance';
import { ARENAS } from '../config/arenas';
import { OWNER, enemyOf, titanOfOwner } from '../config/enemies';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';
import { twistOf } from '../config/twists';
import { CREDITS } from '../config/shop';
import { clockText, creditsChip, plural, points } from './dom';

export const modeName = (game: Game): string =>
  (game.obsession ? `${game.mode.name}: ${twistOf(game.obsession).name}`
    : game.special ? `${game.mode.name}: ${game.special.name}`
    : game.picked ? `${game.mode.name}: ${ARENAS[game.picked].name}`
    : game.mode.name);

const lower = (who: string) => who.replace(/^(Your|The|An?)\b/, (w) => w.toLowerCase());

/** Whoever this number stands for: one of your ghosts, an enemy or the boss. */
export function nameOf(owner: number): string {
  const enemy = enemyOf(owner);
  if (enemy) return `A ${enemy.name}`;
  const titan = titanOfOwner(owner);
  if (titan) return titan.name;
  if (owner === OWNER.arena) return 'A bumper';
  if (owner === OWNER.surprise) return 'A bursting core';
  if (owner === OWNER.fake) return 'A fake core';
  if (owner > 0) return `Ghost ${owner}`;
  if (owner === OWNER.echo) return 'Your echo';
  if (owner === OWNER.mirror) return 'Your mirror';
  return owner < 0 ? 'Your shadow' : 'The boss’s heart';
}

/** "Ghost 3 shot you", from the last thing that cost a heart. */
export function causeOfDeath(game: Game): string {
  const h = game.lastHurt;
  if (!h) return 'You ran out of time';
  const who = nameOf(h.owner);
  switch (h.how) {
    case 'time': return 'You ran out of time';
    case 'rival': return 'Your past self met its quota';
    case 'hand': return 'The clock hand cut you down';
    case 'embers': return 'You flew into your own fire';
    case 'grinder': return 'The grinder got you';
    case 'walls': return 'The electric wall got you';
    case 'laser': return 'A laser cut you down';
    case 'lava': return 'The floor burned you';
    case 'hole': return 'The black hole swallowed you';
    case 'spikes': return 'You hit a core’s spikes';
    case 'hotCore': return 'Your hot core blew up on you';
    case 'meteor': return 'A meteor hit you';
    case 'own': return 'Your own bullet hit you';
    case 'bullet': return `${who} shot you`;
    case 'touch': return h.owner < 0 && (enemyOf(h.owner) || titanOfOwner(h.owner)) ? `${who} caught you` : `You flew into ${lower(who)}`;
    case 'blade': return `${who}’s blade cut you`;
    case 'mine': return enemyOf(h.owner) ? 'A mine blew you up' : `${who}’s mine blew you up`;
    case 'beam': return titanOfOwner(h.owner) ? `${who} had you in its sights` : `${who}’s beam hit you`;
    case 'saws': return `${who}’s flying blade cut you`;
    case 'storm': return `${who}’s bullet storm hit you`;
    case 'blast': return `${who}’s blast dash caught you`;
    case 'ultimate': return `${who}’s ultimate caught you`;
  }
}

/** "You flew into your own fire" the way you would tell it yourself. */
export const inFirstPerson = (text: string): string =>
  text.replace(/^Your\b/, 'My').replace(/\byour\b/g, 'my').replace(/^You\b/, 'I').replace(/\byou\b/g, 'me');

const NS = 'http://www.w3.org/2000/svg';

function line(track: Readonly<Track>, from: number, ticks: number, color: string, className: string): SVGPathElement {
  let d = '';
  for (let i = from; i < ticks; i += 6) {
    // No line where you leapt, through a wormhole or into a ghost's place.
    const leapt = i > from && Math.hypot(track.x[i]! - track.x[i - 6]!, track.y[i]! - track.y[i - 6]!) > 160;
    d += `${i > from && !leapt ? 'L' : 'M'}${Math.round(track.x[i]!)} ${Math.round(track.y[i]!)}`;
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
  svg.append(...tracks.map((t) => line(t, 0, ROUND.ticks, ghostColor(t.round), pick(t))));
  if (game.mode.id === 'rush' && !dead) svg.append(line(game.path, 0, game.tick, '#7df9ff', 'you'));
  if (dead && game.tick > 1 && game.lastHurt?.how !== 'time') {
    const { x, y } = game.player;
    // Without a clock that can be minutes: the end is what counts.
    svg.append(line(game.path, Math.max(0, game.tick - ROUND.ticks), game.tick, '#7df9ff', 'you'));
    const cross = document.createElementNS(NS, 'path');
    cross.setAttribute('d', `M${x - 24} ${y - 24}L${x + 24} ${y + 24}M${x + 24} ${y - 24}L${x - 24} ${y + 24}`);
    cross.setAttribute('class', 'cross');
    svg.append(cross);
  }
  return svg;
}

export interface RunResult {
  game: Game;
  /** Best score on this difficulty before this run. Null: a day's special rule, kept apart from the others. */
  best: number | null;
  practice: boolean;
  /** The time to beat in Boss Rush, in ticks, or 0. */
  fastest: number;
  /** Somebody's score to beat, on the same seed. */
  target: number | null;
  /** Your day so far, this run included, if this was the daily challenge. */
  daily: { best: number; tries: number; streak: string } | null;
  /** The ghost that keeps getting you, in words. */
  rival: string | null;
  ghostColor: (round: number) => string;
  /** What the run paid, and what you have now. */
  credits: { earned: number; total: number };
}

export function summary({ game, best, fastest, practice, target, daily, rival, ghostColor, credits }: RunResult): HTMLElement {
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
    ? (game.mode.id === 'classic' ? 'Your last flight, among the ghosts you made' : 'Your last flight')
    : game.mode.id === 'rush' ? 'Your last fight'
    : !game.mode.timed
      ? 'How you flew before the last boss'
      : `Everyone you were: ${plural(game.tracks.length, 'ghost')}`);

  const side = add(root, 'div', 'summary-side');
  const final = game.finalScore;
  add(side, 'div', 'summary-label', `${modeName(game)} on ${game.difficulty.name}`);
  add(side, 'div', 'summary-score', points(final));
  if (dead) add(side, 'div', 'summary-note', `You keep a quarter of ${points(game.score)}`);
  const verdict = practice ? 'Practice run, not saved'
    : best === null ? ''
    : final === 0 && best === 0 ? 'No points this time'
    : final > best ? (best > 0 ? `New best! Up from ${points(best)}` : 'Your first best score!')
    : `${points(best - final)} short of your best`;
  if (verdict) add(side, 'div', best !== null && final > best && !practice ? 'summary-verdict new' : 'summary-verdict', verdict);

  if (game.mode.id === 'rush' && game.won && !practice) {
    const faster = !fastest || game.clock < fastest;
    add(side, 'div', faster ? 'summary-verdict new' : 'summary-verdict',
      !fastest ? `All five in ${clockText(game.clock)}!`
        : faster ? `Fastest yet! Before: ${clockText(fastest)}`
        : `Your fastest is ${clockText(fastest)}`);
  }
  if (target !== null) {
    const ahead = final - target;
    add(side, 'div', ahead > 0 ? 'summary-verdict new' : 'summary-verdict',
      ahead > 0 ? `Challenge beaten by ${points(ahead)}!`
        : ahead === 0 ? 'Level with the challenge'
        : `${points(-ahead)} short of the challenge`);
  }
  if (!practice) {
    const paid = add(side, 'div', 'summary-credits');
    paid.append(creditsChip(credits.earned), credits.earned ? ` earned. You have ${points(credits.total)}` : `. You get 1 for every ${points(CREDITS.pointsEach)} points you keep`);
  }
  if (daily) add(side, 'div', 'summary-verdict', `Today’s best: ${points(daily.best)} (try ${daily.tries})`);
  if (daily?.streak) add(side, 'div', 'summary-verdict new', daily.streak);
  if (rival) add(side, 'div', 'summary-verdict rival', rival);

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
  if (game.mode.id === 'rush') fact('Clock', clockText(game.clock), 'gold');
  else fact('Cores smashed', points(stats.cores), 'gold');
  fact(game.mode.id === 'classic' ? 'Ghosts killed' : 'Enemies killed', points(stats.ghosts), 'ghosts');
  fact('Near misses', `${points(stats.nearMisses)}, best streak ${stats.streak}`, 'you');
  fact('Bosses beaten', points(stats.bosses), 'hurt');
  if (top.round && game.mode.timed) fact('Best round', `Round ${top.round}, ${points(top.score)}`);
  return root;
}

const SAME = { classic: 'cores', twist: 'twists to choose from', obsession: 'twist', endless: 'enemies', rush: 'bosses' } as const;

/** Plain text for a chat message. The link, if there is one, starts the same run. */
export function shareText(game: Game, link: string | null, day: string | null): string {
  const rush = game.mode.id === 'rush';
  const where = game.mode.timed ? `round ${game.round}` : rush ? `${plural(game.stats.bosses, 'boss').replace('bosss', 'bosses')}` : plural(game.depth, 'core');
  const how = game.status === 'dead'
    ? `I fell ${game.mode.timed ? 'in' : 'after'} ${where}. ${inFirstPerson(causeOfDeath(game))}.`
    : game.won && rush ? `I beat all five bosses in ${clockText(game.clock)}.`
    : game.won ? `I outlived myself and banked it after round ${game.round}.`
    : `I banked it after ${where}.`;
  const lines = [
    day ? `Yesterme daily challenge, ${day}` : 'Yesterme',
    how,
    `Score ${points(game.finalScore)} in ${modeName(game)} on ${game.difficulty.name}, ${plural(game.stats.cores, 'core')}, ${plural(game.stats.ghosts, 'ghost')} killed`,
    link ? `Can you beat me? Same ${SAME[game.mode.id]} and same first upgrades:` : 'Can you beat me?',
  ];
  if (link) lines.push(link);
  return lines.join('\n');
}
