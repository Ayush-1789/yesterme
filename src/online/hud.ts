import { TICK_RATE } from '../config/balance';
import { ATTACKS, BOSS, HEIST, PHASES, ULTS, type AttackId, type OnlineArenaId } from '../config/online';
import { ULTIMATES } from '../config/ships';
import type { IconId } from '../render/icons';
import { css } from '../render/looks';
import { Boss } from '../sim/online/boss';
import type { Fight } from '../sim/online/fight';
import { Heist } from '../sim/online/heist';
import { Possession } from '../sim/online/possession';
import { ultimateOf } from '../sim/online/ultimates';
import { clockText, el, icon, make } from '../ui/dom';

/** Who plays, as this phone sees them. */
export interface Cast {
  seat: number;
  names: readonly string[];
  colors: readonly number[];
}

export const ATTACK_ICONS: Readonly<Record<AttackId, IconId>> = {
  cannon: 'cannon', ring: 'spiky-explosion', charge: 'comet-spark', laser: 'laser-blast', hole: 'vortex', summon: 'missile-swarm',
  mines: 'land-mine', dark: 'candle-light', cage: 'locked-fortress', past: 'two-shadows',
};

const nameOf = (cast: Cast, seat: number): string => (seat === cast.seat ? 'You' : cast.names[seat] ?? 'Nobody');
const wins = (cast: Cast, seat: number): string => (seat === cast.seat ? 'You win' : `${nameOf(cast, seat)} wins`);
const seconds = (ticks: number): number => Math.ceil(ticks / TICK_RATE);

interface Verdict {
  title: string;
  won: boolean;
  body: string;
}

/** How the match ended, and whether that is good news. */
export function verdict(f: Fight, cast: Cast): Verdict {
  const played = byRules(f, cast);
  const { side } = f.ships[cast.seat]!;
  const gone = f.ships.flatMap((s, seat) => (s.gone && seat !== cast.seat ? [seat] : []));
  if (!gone.length) return played;
  const left = `${gone.map((seat) => cast.names[seat]).join(' and ')} left the match`;
  // Without anybody to play against, it ended right there.
  return f.ships.every((s) => s.gone || s.side === side)
    ? { title: left, won: played.won, body: `So it ended early, and you win.${f instanceof Heist ? ` It was ${played.body}` : ''}` }
    : { ...played, body: [played.body, `${left}.`].filter(Boolean).join(' ') };
}

function byRules(f: Fight, cast: Cast): Verdict {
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

const ARENA_HINTS: Readonly<Record<OnlineArenaId, string>> = {
  bumpers: 'Every hit charges a bumper until it bursts.',
  wormholes: 'One bullet goes into a wormhole, three come out.',
  clockwork: 'Dash through the hands of the clock.',
  grinder: 'The belts carry you. Stay away from the walls on the left and right.',
};
/** How long the arena is explained at the start of a match. */
const ARENA_HINT = 5 * TICK_RATE;
/** And the boss's cannon. */
const FIRST_HINT = 8 * TICK_RATE;

/** What to do right now, for somebody who does not know the mode by heart. */
function hint(f: Fight, cast: Cast, touch: boolean): string {
  const own = f.ships[cast.seat]!;
  const first = f.phase === 'ready' && f.round === 1;
  if (f.phase === 'play' && own.still > 0) return 'You are frozen!';
  if (f.phase === 'play' && own.cloak > 0) return 'Nobody can see you.';
  const started = f instanceof Boss ? BOSS.ticks - f.time : f.round === 1 ? f instanceof Heist ? HEIST.roundTicks - f.time : (f as Possession).clock : Infinity;
  if (f.scene && f.phase === 'play' && started < ARENA_HINT && !(f instanceof Boss && f.boss === cast.seat)) return ARENA_HINTS[f.scene.id];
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
    if (own.gold) return `The golden core is worth ${HEIST.gold.worth}. Bring it home! You cannot dash with it.`;
    if (f.overtime) return 'The next one to be ahead wins!';
    const { gold } = f;
    const carrier = f.ships[gold.seat];
    if (carrier) return carrier.side === own.side ? `${cast.names[carrier.seat]} has the golden core. Cover them!` : `${cast.names[carrier.seat]} has the golden core. Stop them!`;
    if (!gold.banked && gold.wait <= HEIST.gold.warn) return gold.wait ? 'A golden core is coming…' : `Get the golden core. It is worth ${HEIST.gold.worth}!`;
    return own.load >= HEIST.carry ? 'You are full. Bring them home.' : '';
  }
  if (!(f instanceof Boss)) return '';
  if (cast.seat === f.boss) {
    if (f.phase !== 'play') return '';
    if (f.weak.all && f.weak.left > 0) return 'You are stunned!';
    if (f.act?.id === 'laser') return 'Keep aiming to steer the laser.';
    if (started < FIRST_HINT) return touch ? 'Hold Cannon and drag it to aim.' : 'Hold the mouse button to fire your cannon.';
    return f.past === 'ready' ? `Your past is ready: ${touch ? 'tap Ultimate' : 'press E'}!` : '';
  }
  if (first) return 'Bring the boss down in time. Hit the golden side: it opens for a moment after every attack.';
  if (f.phase !== 'play') return '';
  if (!own.in) return 'You are down. A friend has to stay close to you for 3 seconds.';
  const cage = f.bodies.find((b) => b.kind === 'cage');
  const alone = !f.hunters.some((s) => s.in && s.seat !== cast.seat);
  if (cage) return cage.seat === cast.seat ? `You are caged. ${alone ? 'It opens by itself in a moment.' : 'A friend has to shoot the cage open.'}` : `Shoot the cage to free ${cast.names[cage.seat]}!`;
  const down = f.hunters.find((s) => !s.in && !s.gone);
  return down ? `Stay close to ${cast.names[down.seat]} to bring them back.` : '';
}

/** Before the fight, while the others choose an upgrade, the boss reads what its buttons do. */
const isBriefing = (f: Fight, cast: Cast): boolean => f instanceof Boss && f.boss === cast.seat && f.time === BOSS.ticks
  && (f.phase === 'pick' || (f.phase === 'ready' && f.left > PHASES.ready));

/** Big text in the middle. */
function news(f: Fight, cast: Cast): string {
  if (f.phase === 'ready' && f.left <= PHASES.ready) return String(seconds(f.left));
  if (f.phase === 'rest' && f instanceof Possession) {
    const winner = f.results[f.results.length - 1]!;
    return winner < 0 ? 'Nobody wins this round' : `${wins(cast, winner)} round ${f.round}`;
  }
  if (f.phase === 'rest') return f.round >= HEIST.rounds ? 'Time!' : `Round ${f.round} is over`;
  if (f.phase === 'pick' && !f.ships[cast.seat]!.offers.length && !isBriefing(f, cast)) {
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
    const ids: AttackId[] = boss ? ['cannon', 'charge', ...boss.extras, 'past'] : [];
    const keys = ['Click', 'Space', ...(boss?.extras.map((_, i) => String(i + 1)) ?? []), 'E'];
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
    el('brief-list').replaceChildren(...ids.filter((id) => id !== 'past').map((id, i) => make('li', '', icon(ATTACK_ICONS[id]),
      make('span', '', make('strong', '', ATTACKS[id].name), ` ${ATTACKS[id].help}`), make('kbd', '', keys[i]!))));
    el('attacks').hidden = !boss;
    el('power').hidden = !!boss;
    document.body.classList.toggle('is-boss', !!boss);
    el('touch-fire-button').textContent = boss ? 'Cannon' : 'Fire';
    el('touch-dash').textContent = boss ? 'Charge' : 'Dash';
  }

  end(): void {
    el('attacks').hidden = el('boss-brief').hidden = el('power').hidden = el('emote-row').hidden = true;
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
    const own = f.ships[cast.seat]!;
    if (!this.buttons.length) {
      const { name } = ULTIMATES[ultimateOf(f, cast.seat)];
      const ready = own.charge >= ULTS.charge;
      setText('power-label', ready ? `Press E: ${name}` : name);
      el('power').classList.toggle('ready', ready);
      el('power-fill').style.transform = `scaleX(${own.charge / ULTS.charge})`;
    }
    if (!this.buttons.length || !(f instanceof Boss)) return;
    el('boss-brief').hidden = !!message || !isBriefing(f, cast);
    for (const { id, button } of this.buttons) {
      button.classList.toggle('ready', f.phase === 'play' && f.canStart(id));
      button.classList.toggle('now', f.act?.id === id);
      button.style.setProperty('--full', String(Math.min(1, f.energy / Math.max(1, ATTACKS[id].cost))));
      if (id === 'past') button.hidden = f.past !== 'ready';
    }
  }
}

export function setText(id: string, text: string): void {
  if (el(id).textContent !== text) el(id).textContent = text;
}
