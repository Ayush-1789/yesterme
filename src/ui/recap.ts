import { GHOST, PLAYER, ROUND, SCORE, TICK_RATE, isBossRound } from '../config/balance';
import { quotaOn } from '../config/difficulty';
import type { Game } from '../sim/game';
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
  const next = g.round + 1;
  const left = plural(ghosts, 'ghost');
  return make('div', 'tiles',
    g.boss
      ? tile(g.met ? 'good' : 'bad', 'Boss', g.met ? 'Beaten' : 'Escaped', g.met ? 'You win back a heart' : 'You lost a heart')
      : tile(g.met ? 'good' : 'bad', 'Cores', `${g.progress} / ${g.quota}`, g.met ? 'Quota met' : 'Missed: you lost a heart'),
    tile('hurt', 'Hearts', hearts(g.player.hearts), g.player.hearts === 1 ? 'Last one!' : `${g.player.hearts} left`),
    tile('gold', 'Score', points(g.score), `×${g.multiplier + SCORE.multiplierPerRound} next round`),
    isBossRound(next)
      ? tile('hurt', `Round ${next}`, 'Boss', `${left}, fighting as one`)
      : tile('ghosts', `Round ${next}`, left, `Quota: ${quotaOn(g.difficulty, next)} cores`),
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
