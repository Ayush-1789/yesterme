import { ATTACKS, ATTACK_PICKS, EXTRA_ATTACKS, ONLINE_MODES, ONLINE_MODE_IDS, gearOf, type ExtraAttackId, type OnlineModeId } from '../config/online';
import type { Profile, Setup } from '../net/talk';
import type { IconId } from '../render/icons';
import { UPGRADE_ICONS, css } from '../render/looks';
import { gearLevel, type Ship } from '../sim/online/fight';
import { icon, make } from '../ui/dom';
import { ATTACK_ICONS } from './hud';
import { distinctNames, sidesOf } from './room';
import { colorsFor } from './view';

export const MODE_LOOKS: Readonly<Record<OnlineModeId, { icon: IconId; color: string }>> = {
  possession: { icon: 'ghost', color: '#b7a6ff' },
  heist: { icon: 'cut-diamond', color: '#ffd166' },
  boss: { icon: 'daemon-skull', color: '#ff6b78' },
};

const button = (className: string, action: (() => void) | null, ...content: (Node | string)[]): HTMLButtonElement => {
  const b = make('button', className, ...content) as HTMLButtonElement;
  b.type = 'button';
  if (action) b.addEventListener('click', action);
  else b.disabled = true;
  return b;
};

export interface LobbyView {
  setup: Setup;
  people: readonly Profile[];
  own: number;
  isHost: boolean;
  onMode: (mode: OnlineModeId) => void;
  onSides: () => void;
  onAttacks: (ids: ExtraAttackId[]) => void;
}

/** Who is here, what you are going to play, and who is on whose side. */
export function lobby({ setup, people, own, isHost, onMode, onSides, onAttacks }: LobbyView): HTMLElement {
  const seat = people.findIndex((p) => p.page === own);
  const sides = sidesOf(setup, people);
  const names = distinctNames(people);
  const colors = colorsFor(sides, Math.max(0, seat), setup.mode === 'boss');
  const chips = (only: (i: number) => boolean) => people.flatMap((p, i) => {
    if (!only(i)) return [];
    const chip = make('span', 'friend', setup.mode === 'boss' && sides[i] === 0 ? icon('daemon-skull') : make('span', 'dot'),
      `${names[i]}${p.page === own ? ' (you)' : ''}${p.busy ? ', in a match' : ''}`);
    chip.style.color = css(colors[i]!);
    return [chip];
  });
  const teams = setup.mode !== 'possession' && people.length > 1
    ? [...chips((i) => sides[i] === 0), make('span', 'soft', 'against'), ...chips((i) => sides[i] === 1)]
    : chips(() => true);
  const canMix = setup.mode === 'boss' ? people.length > 1 : setup.mode === 'heist' && people.length === 4;
  const row = make('div', 'friends', ...teams);
  if (canMix && isHost) row.append(button('small', onSides, setup.mode === 'boss' ? 'Change boss' : 'Mix teams'));

  const modes = ONLINE_MODE_IDS.map((id) => {
    const m = ONLINE_MODES[id];
    const { icon: picture, color } = MODE_LOOKS[id];
    const card = button('card mode', isHost ? () => onMode(id) : null,
      make('span', 'mode-top', icon(picture), make('span', 'card-name', m.name)), make('span', '', m.pitch), make('span', 'card-fact', m.who));
    card.style.setProperty('--path', color);
    card.setAttribute('aria-pressed', String(setup.mode === id));
    return card;
  });
  const boss = setup.mode === 'boss' && people.length > 1 ? people[sides.indexOf(0)] : undefined;
  return make('div', 'lobby', row, make('div', 'modes', ...modes),
    ...(boss ? [boss.page === own ? attackPicker(boss.attacks, onAttacks) : make('p', 'soft', `${boss.name} is the boss and picks ${ATTACK_PICKS} attacks.`)] : []));
}

/** Choosing a fourth attack takes out the one chosen first. */
function attackPicker(chosen: readonly ExtraAttackId[], onAttacks: (ids: ExtraAttackId[]) => void): HTMLElement {
  return make('div', 'attack-picker', make('span', 'soft', `You are the boss. Your ${ATTACK_PICKS} attacks:`),
    ...EXTRA_ATTACKS.map((id) => {
      const b = button('small', () => {
        if (!chosen.includes(id)) onAttacks([...chosen.slice(1), id]);
      }, icon(ATTACK_ICONS[id]), ATTACKS[id].name);
      b.title = ATTACKS[id].help;
      b.setAttribute('aria-pressed', String(chosen.includes(id)));
      return b;
    }),
    make('span', 'attack-help', chosen.map((id) => `${ATTACKS[id].name}: ${ATTACKS[id].help}`).join(' ')));
}

/** Three upgrades to choose from, against the clock. */
export function offerCards(ship: Ship, pick: (slot: number) => void): HTMLElement {
  return make('div', 'offers', ...ship.offers.map((id, i) => {
    const g = gearOf(id);
    const level = gearLevel(ship.picks, id);
    return button(`card ${g.kind}`, () => pick(i + 1),
      icon(UPGRADE_ICONS[id]), make('span', 'card-name', g.name), make('span', 'card-kind', level ? 'Level II' : { weapon: 'Weapon', dash: 'Dash', defence: 'Defence' }[g.kind]),
      make('span', 'card-help', g.help[level]!), make('span', 'card-key', String(i + 1)));
  }));
}
