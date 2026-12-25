import { GHOST, PLAYER, ROUND, TICK_RATE } from '../config/balance';
import { isDoubleRound } from '../config/twists';
import type { Game } from '../sim/game';
import { enemyChips } from './modeCards';
import { make, plural, points, svg } from './dom';

export const hearts = (left: number): HTMLElement => {
  const kept = Math.max(0, left);
  return make('span', 'hearts',
    '♥'.repeat(kept), make('span', 'lost', '♥'.repeat(Math.max(0, PLAYER.hearts - kept))));
};

function tile(tone: string, label: string, value: Node | string, note: string): HTMLElement {
  return make('div', `tile ${tone}`,
    make('span', 'tile-label', label), make('strong', '', value), make('span', 'tile-note', note));
}

/** How the round went and what comes next, as four facts instead of a paragraph. */
export function roundRecap(g: Game, ghosts: number): HTMLElement {
  if (!g.mode.timed) return stretchRecap(g);
  const next = g.round + 1;
  const left = plural(ghosts, 'ghost');
  const quota = `Quota: ${g.quotaOf(next)} cores`;
  const crowd = g.crowdOf(next);
  const reversed = g.laws.reversed;
  return make('div', 'tiles',
    g.boss
      ? tile(g.met ? 'good' : 'bad', 'Boss', g.met ? 'Beaten' : 'Escaped', g.met ? 'You win back a heart' : 'You lost a heart')
      : reversed
        ? tile(g.met ? 'good' : 'bad', 'Your past self', `${g.progress} / ${g.quota}`,
          g.met ? 'You stopped it' : 'It met its quota: you lost a heart')
      : tile(g.met ? 'good' : 'bad', 'Cores', `${g.progress} / ${g.quota}`, g.met ? 'Quota met' : 'Missed: you lost a heart'),
    tile('hurt', 'Hearts', hearts(g.player.hearts), g.player.hearts === 1 ? 'Last one!' : `${g.player.hearts} left`),
    tile('gold', 'Score', points(g.score), `×${g.multiplierOf(next)} next round`),
    g.mode.isBoss(next)
      ? tile('hurt', `Round ${next}`, 'Boss', `${left}, fighting as one`)
      : crowd ? tile('you', `Round ${next}`, enemyChips(crowd.kinds), quota)
      : g.mode.id === 'twist'
        ? tile('ghosts', `Round ${next}`, isDoubleRound(next) ? 'Two twists' : g.bringsGhosts(next) ? left : 'New twist', 'You choose which')
      : tile('ghosts', `Round ${next}`, left, quota),
  );
}

/** The same for Endless, which has no rounds. */
function stretchRecap(g: Game): HTMLElement {
  const next = g.round + 1;
  const crowd = g.crowdOf(next);
  return make('div', 'tiles',
    tile('gold', 'Cores so far', points(g.depth), g.boss ? 'Boss beaten' : `Upgrade ${g.round} earned`),
    tile('hurt', 'Hearts', hearts(g.player.hearts), g.player.hearts === 1 ? 'Last one!' : `${g.player.hearts} left`),
    tile('gold', 'Score', points(g.score), `×${g.multiplierOf(next)} from here on`),
    crowd ? tile('you', 'Next', enemyChips(crowd.kinds), `${g.quotaOf(next)} cores to the next upgrade`)
      : tile('hurt', 'Next', 'Boss', 'Made of you'),
  );
}

/** The whole game in three pictures, for the title screen. */
export function howItWorks(): HTMLElement {
  const step = (tone: string, d: string, title: string, text: string) =>
    make('li', tone, svg('0 0 24 24', d), make('div', '', make('strong', '', title), text));
  const ship = 'M21 12 5 4l4 8-4 8Z';
  return make('ol', 'steps',
    step('gold', 'M12 3 21 12 12 21 3 12ZM12 9l3 3-3 3-3-3Z', 'Smash cores', `Meet the quota in ${ROUND.ticks / TICK_RATE} seconds to earn an upgrade.`),
    step('ghosts', ship, 'Meet yourself', `Each round returns as a ghost. Killing it counts as ${GHOST.coreValue} cores.`),
    step('you', 'M12 4v11M7 10l5 5 5-5M4 20h16', 'Bank or risk', 'Leave with your score, or play on for more.'),
  );
}
