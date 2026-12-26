import { TICK_RATE } from '../config/balance';
import { ATTACKS, BOSS, HEIST, PHASES, type AttackId } from '../config/online';
import type { IconId } from '../render/icons';
import { css } from '../render/looks';
import { Boss } from '../sim/online/boss';
import type { Fight } from '../sim/online/fight';
import { Heist } from '../sim/online/heist';
import { Possession } from '../sim/online/possession';
import { clockText, el, icon, make } from '../ui/dom';

/** Who plays, as this phone sees them. */
export interface Cast {
  seat: number;
  names: readonly string[];
  colors: readonly number[];
}

export const ATTACK_ICONS: Readonly<Record<AttackId, IconId>> = {
  ring: 'spiky-explosion', charge: 'comet-spark', laser: 'laser-blast', hole: 'vortex', summon: 'missile-swarm',
  mines: 'land-mine', dark: 'candle-light', cage: 'locked-fortress', past: 'two-shadows',
};

const nameOf = (cast: Cast, seat: number): string => (seat === cast.seat ? 'You' : cast.names[seat] ?? 'Nobody');
const wins = (cast: Cast, seat: number): string => (seat === cast.seat ? 'You win' : `${nameOf(cast, seat)} wins`);
const seconds = (ticks: number): number => Math.ceil(ticks / TICK_RATE);

/** How the match ended, and whether that is good news. */
export function verdict(f: Fight, cast: Cast): { title: string; won: boolean; body: string } {
  const own = f.ships[cast.seat]!.side;
  const won = f.winners.includes(own);
  if (f instanceof Heist) {
    const score = `${f.vaults[own]} to ${f.vaults[1 - own]} cores.`;
    return { title: f.winners.length ? (won ? 'You win the heist' : 'They win the heist') : 'A draw', won, body: score };
  }
  if (f instanceof Boss) {
    const boss = cast.seat === f.boss;
    const fell = f.winners.includes(1);
    const name = cast.names[f.boss]!;
    return fell
      ? { title: boss ? 'They brought you down' : `You brought ${name} down`, won, body: `With ${clockText(f.time, false)} left on the clock.` }
      : { title: boss ? 'You win' : `${name} wins`, won, body: f.time <= 0 ? 'The boss held out to the end.' : 'Nobody was left standing.' };
  }
  if (f.winners.length !== 1) return { title: 'A draw', won: false, body: '' };
  return { title: wins(cast, f.winners[0]!), won, body: 'The last ship alive.' };
}

/** The line at the top. Built again only when it changes. */
function score(f: Fight, cast: Cast): { key: string; build: () => Node[] } {
  const chip = (seat: number, text: string, faded = false) => {
    const e = make('span', faded ? 'who faded' : 'who', text);
    e.style.color = css(cast.colors[seat]!);
    return e;
  };
  if (f instanceof Possession) {
    const states = f.souls.map((s, seat) => ({ ...s, gone: f.ships[seat]!.gone }));
    return {
      key: `${f.round}|${states.map((s) => s.state + s.wins + s.gone)}`,
      build: () => [
        make('span', 'soft', `Round ${f.round}`),
        ...states.flatMap((s, seat) => (s.gone ? [] : [chip(seat, `${nameOf(cast, seat)} ${'★'.repeat(s.wins)}${s.state === 'ghost' ? ' (ghost)' : ''}`, s.state !== 'alive')])),
      ],
    };
  }
  if (f instanceof Heist) {
    const own = f.ships[cast.seat]!.side;
    const time = Math.max(0, seconds(f.phase === 'play' ? f.time : 0));
    const [us, them] = [f.vaults[own]!, f.vaults[1 - own]!];
    return {
      key: `${f.round}|${us}|${them}|${time}|${f.overtime}|${f.phase === 'play'}`,
      build: () => [
        make('span', 'soft', f.overtime ? 'Overtime' : `Round ${f.round} of ${HEIST.rounds}`),
        make('span', 'you', `${f.ships.length > 2 ? 'Your team' : 'You'} ${us}`), make('span', '', ':'), make('span', 'them', `${them} ${f.ships.length > 2 ? 'They' : cast.names[1 - cast.seat]!}`),
        make('span', time <= 5 ? 'time low' : 'time', f.phase === 'play' ? String(time) : ''),
      ],
    };
  }
  const time = seconds((f as Boss).time);
  return {
    key: String(time),
    build: () => [make('span', 'soft', 'The boss wins in'), make('span', time <= 15 ? 'time low' : 'time', clockText(time * TICK_RATE, false))],
  };
}

/** What to do right now, for somebody who does not know the mode by heart. */
function hint(f: Fight, cast: Cast, touch: boolean): string {
  const own = f.ships[cast.seat]!;
  const first = f.phase === 'ready' && f.round === 1;
  if (f instanceof Possession) {
    const soul = f.souls[cast.seat]!;
    if (first) return 'Be the last ship alive. If you die, you can still kill as a ghost and come back.';
    if (f.phase !== 'play') return '';
    if (soul.state === 'out') return 'You are out until the next round.';
    if (soul.state === 'alive') return f.edge.x < 300 ? 'Stay inside the red line.' : '';
    const body = f.bodies.find((b) => b.id === soul.holds);
    if (body?.kind === 'chaser') return 'Fire to lunge. Kill somebody to come back.';
    if (body?.kind === 'sniper') return 'Fire to shoot, after a moment of aiming. Kill somebody to come back.';
    if (body?.kind === 'laser') return 'Aim to sweep the laser.';
    if (soul.wait > 0) return `You are a ghost. Wait ${seconds(soul.wait)}…`;
    return `You are a ghost. Fly to something grey and ${touch ? 'press Fire' : 'click'} to take it over.`;
  }
  if (f instanceof Heist) {
    if (first) return 'Bring cores to your vault on your side, or stand in theirs to take some. Later, your past selves help you.';
    if (f.phase === 'ready') return f.round === 2 ? 'Your last round comes back as your crew and does it all again.' : '';
    if (f.phase !== 'play') return '';
    if (!own.in) return `Back in ${seconds(own.work)}…`;
    if (f.overtime) return 'The next one to be ahead wins!';
    return own.load >= HEIST.carry ? 'You are full. Bring them home.' : '';
  }
  if (!(f instanceof Boss)) return '';
  if (cast.seat === f.boss) {
    if (first) return 'Hold out until time runs out, or take them all down. After each attack your back is open for a moment.';
    if (f.phase !== 'play') return '';
    if (f.weak.all && f.weak.left > 0) return 'You are stunned!';
    return f.past === 'ready' ? `Your past is ready: ${touch ? 'tap Ultimate' : 'press E'}!` : '';
  }
  if (first) return 'Bring the boss down in time. Hit the golden side: it opens for a moment after every attack.';
  if (f.phase !== 'play') return '';
  if (!own.in) return 'You are down. A friend has to stay close to you for 3 seconds.';
  const cage = f.bodies.find((b) => b.kind === 'cage');
  if (cage) return cage.seat === cast.seat ? 'You are caged. A friend has to shoot the cage open.' : `Shoot the cage to free ${cast.names[cage.seat]}!`;
  const down = f.hunters.find((s) => !s.in && !s.gone);
  return down ? `Stay close to ${cast.names[down.seat]} to bring them back.` : '';
}

/** Big text in the middle. */
function news(f: Fight, cast: Cast): string {
  if (f.phase === 'ready' && f.left <= PHASES.ready) return String(seconds(f.left));
  if (f.phase === 'rest' && f instanceof Possession) {
    const winner = f.results[f.results.length - 1]!;
    return winner < 0 ? 'Nobody wins this round' : `${wins(cast, winner)} round ${f.round}`;
  }
  if (f.phase === 'rest') return f.round >= HEIST.rounds ? 'Time!' : `Round ${f.round} is over`;
  if (f.phase === 'pick' && !f.ships[cast.seat]!.offers.length) {
    return f.ships.some((s) => s.offers.length) ? 'The others are still choosing…' : '';
  }
  return f.phase === 'over' ? verdict(f, cast).title : '';
}

/** The text and buttons around the arena during a match. */
export class Hud {
  private shown = '';
  private buttons: { id: AttackId; button: HTMLButtonElement }[] = [];

  /** use: a boss button was pressed. */
  begin(f: Fight, cast: Cast, use: (id: AttackId) => void): void {
    this.shown = '';
    const boss = f instanceof Boss && f.boss === cast.seat ? f : null;
    const ids: AttackId[] = boss ? ['ring', 'charge', ...boss.extras, 'past'] : [];
    const keys = ['Click', 'Space', '1', '2', '3', 'E'];
    this.buttons = ids.map((id, i) => {
      const button = make('button', 'attack', icon(ATTACK_ICONS[id]), make('span', 'attack-name', ATTACKS[id].name), make('kbd', '', keys[i]!)) as HTMLButtonElement;
      button.type = 'button';
      button.title = ATTACKS[id].help;
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        use(id);
      });
      return { id, button };
    });
    el('attack-buttons').replaceChildren(...this.buttons.map((b) => b.button));
    el('attacks').hidden = !boss;
    document.body.classList.toggle('is-boss', !!boss);
    el('touch-fire-button').textContent = boss ? 'Ring' : 'Fire';
    el('touch-dash').textContent = boss ? 'Charge' : 'Dash';
  }

  end(): void {
    el('attacks').hidden = true;
    document.body.classList.remove('is-boss');
    for (const id of ['score', 'hint', 'news', 'route']) el(id).textContent = '';
  }

  /** message: something more important than the match, such as a friend who is missing. */
  draw(f: Fight, cast: Cast, message: string, touch: boolean): void {
    const line = score(f, cast);
    if (line.key !== this.shown) {
      this.shown = line.key;
      el('score').replaceChildren(...line.build());
    }
    setText('hint', message ? '' : hint(f, cast, touch));
    setText('news', message || news(f, cast));
    el('news').classList.toggle('big', !message && f.phase === 'ready');
    if (!this.buttons.length || !(f instanceof Boss)) return;
    el('energy-fill').style.transform = `scaleX(${f.energy / BOSS.energy})`;
    for (const { id, button } of this.buttons) {
      button.classList.toggle('ready', f.phase === 'play' && f.canStart(id));
      button.classList.toggle('now', f.act?.id === id);
      if (id === 'past') button.hidden = f.past !== 'ready';
    }
  }
}

export function setText(id: string, text: string): void {
  if (el(id).textContent !== text) el(id).textContent = text;
}
