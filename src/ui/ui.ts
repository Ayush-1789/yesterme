import type { ArenaId } from '../config/arenas';
import { ARENA, TICK_RATE, ULTIMATE } from '../config/balance';
import type { Difficulty, DifficultyId } from '../config/difficulty';
import {
  comboHints, combosOf, levelOf, originEffect, upgradeOf, type Combo, type ComboId, type Picks, type UpgradeId,
  type UpgradeKind,
} from '../config/upgrades';
import { ULTIMATES } from '../config/ships';
import type { TwistId } from '../config/twists';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';
import { arenaChip, twistChip } from './modeCards';
import { clockText, el, icon, make, points, svg } from './dom';
import type { IconId } from '../render/icons';
import { UPGRADE_ICONS } from '../render/looks';

const DANGER: Record<DifficultyId, { icon: IconId; color: string; pitch: string }> = {
  easy: { icon: 'feather', color: '#8fe0a4', pitch: 'Slower bullets, smaller quotas and more time for bosses.' },
  medium: { icon: 'crossed-swords', color: '#ffd166', pitch: 'The game as it was meant to be.' },
  hard: { icon: 'skull-crossed-bones', color: '#ff6b78', pitch: 'Faster bullets, bigger quotas and less time for bosses.' },
};

/** best: what you have reached so far, in words. */
export function difficultyCard(d: Difficulty, best: string, action: () => void): Card {
  const { icon: id, color, pitch } = DANGER[d.id];
  return {
    picture: icon(id), name: d.name, color, keyed: true, action,
    help: make('span', '', pitch,
      make('span', 'card-fact', `Score ×${d.scoreScale}`),
      make('span', 'card-fact', best)),
  };
}

/** Matches the fade-in of .guarded in style.css. */
const GUARD_MS = 800;

const COMBO_ICONS: Record<ComboId, IconId> = {
  pinball: 'pinball-flipper', lastStand: 'broken-shield', chain: 'mine-explosion', railgun: 'laser-blast',
  storm: 'spiky-explosion', boomerang: 'boomerang', buzzsaw: 'circular-saw', timeBomb: 'time-bomb',
};

const KIND_NAMES = { weapon: 'Weapon', dash: 'Dash', defence: 'Defence' } as const;

const LEVELS = ['', 'I', 'II', 'III'] as const;

/** Icon and name in the colour of its kind, with its level once that is more than one. */
const upgradeChip = (picks: Picks, id: UpgradeId): HTMLElement => {
  const u = upgradeOf(id);
  const level = levelOf(picks, id);
  const origin = id === picks[0];
  const chip = make('span', `chip ${u.kind}${origin ? ' origin' : ''}`,
    icon(UPGRADE_ICONS[id]), make('span', 'chip-name', u.name),
    ...(level > 1 ? [make('span', 'chip-level', LEVELS[level]!)] : []));
  chip.title = `${u.name}, level ${level}${origin ? ', your Origin' : ''}`;
  return chip;
};

const comboChip = (c: Combo): HTMLElement => {
  const chip = make('span', 'chip combo', icon(COMBO_ICONS[c.id]), make('span', 'chip-name', c.name));
  chip.title = `${c.name}: ${c.help}`;
  return chip;
};

/** Every upgrade once, Origin first. */
const chipsFor = (picks: Picks): HTMLElement[] => [...new Set(picks)].map((id) => upgradeChip(picks, id));

/** For the pause screen: what you have, and what your combos do. */
export const upgradeChips = (picks: Picks, rules: HTMLElement[] = []): HTMLElement =>
  make('div', 'loadout', ...rules,
    make('div', 'chips', ...chipsFor(picks)),
    ...combosOf(picks).map((c) => make('div', 'combo-line', icon(COMBO_ICONS[c.id]), make('strong', '', c.name), ` ${c.help} ${c.ghost}`)));

/** A big choice with a picture. */
export interface Card {
  picture: SVGSVGElement;
  /** A second one, when it is two things at once. */
  extraPicture?: SVGSVGElement;
  name: string;
  help: Node | string;
  kind?: UpgradeKind;
  /** The level this would bring it to. */
  level?: number;
  /** What your Origin and combos have to do with it. */
  notes?: HTMLElement[];
  /** What your ghosts gain. Null: nothing. Left out: not about ghosts. */
  ghost?: string | null;
  color?: string;
  /** Number key shortcut. Off for ghosts, whose own numbers would clash with it. */
  keyed?: boolean;
  action: () => void;
}

const names = (ids: readonly UpgradeId[]): string => ids.map((id) => upgradeOf(id).name).join(', ');

/** What gets stronger or weaker, and which combos this completes or brings within one pick. */
function pickNotes(picks: Picks, id: UpgradeId, useless: readonly UpgradeId[]): HTMLElement[] {
  const notes: HTMLElement[] = [];
  const note = (tone: string, text: string, picture?: IconId) =>
    notes.push(make('span', `note ${tone}`, ...(picture ? [icon(picture), ' '] : []), text));
  if (picks.length === 0) {
    const { stronger, weaker, reshapes = {} } = upgradeOf(id).origin;
    note('up', `▲ Boosts ${names(stronger)}`);
    for (const [other, how] of Object.entries(reshapes)) note('up', `▲ ${names([other as UpgradeId])} ${how}`);
    note('down', `▼ Weakens ${names(weaker)}`);
  } else {
    const origin = upgradeOf(picks[0]!);
    const effect = originEffect(picks, id);
    if (effect > 0) note('up', `▲ 25% stronger with your Origin`);
    if (effect < 0) note('down', `▼ 25% weaker with your Origin`);
    const reshaped = origin.origin.reshapes?.[id];
    if (reshaped) note('up', `▲ With your Origin it ${reshaped}`);
  }
  const { unlocks, near } = comboHints(picks, id);
  for (const c of unlocks) note('unlocks', `${c.name}: ${c.help}`, COMBO_ICONS[c.id]);
  // The rarer the combo, the more a hint is worth. More than two would not fit.
  const hints = near.filter((n) => !useless.includes(n.missing)).sort((a, b) => b.combo.needs.length - a.combo.needs.length);
  for (const { combo, missing } of hints.slice(0, unlocks.length ? 1 : 2)) {
    note('near', `Add ${names([missing])} for ${combo.name}`, COMBO_ICONS[combo.id]);
  }
  return notes;
}

/** useless: upgrades that cannot turn up in this run. ghosts: whether this run has any. */
export function upgradeCard(id: UpgradeId, picks: Picks, useless: readonly UpgradeId[], ghosts: boolean, action: () => void): Card {
  const u = upgradeOf(id);
  const level = levelOf(picks, id) + 1;
  const { unlocks } = comboHints(picks, id);
  const combos = unlocks.length ? `They get ${unlocks.map((c) => c.name).join(' and ')} too.` : null;
  const ghost = [u.ghost[level - 1], combos].filter(Boolean);
  return {
    picture: icon(UPGRADE_ICONS[id]), name: u.name, help: u.help[level - 1]!, kind: u.kind, level,
    notes: pickNotes(picks, id, useless), ...(ghosts && { ghost: ghost.join(' ') || null }), keyed: true, action,
  };
}

/** Shows the path the ghost flies, so you can tell which one has been hurting you. */
export function ghostCard(track: Track, color: number, action: () => void): Card {
  let d = '';
  for (let i = 0; i < track.x.length; i += 12) {
    d += `${i ? 'L' : 'M'}${Math.round(track.x[i]!)} ${Math.round(track.y[i]!)}`;
  }
  const picture = svg(`0 0 ${ARENA.w} ${ARENA.h}`, d, 'path');
  return {
    picture, name: `Ghost ${track.round}`, color: `#${color.toString(16).padStart(6, '0')}`,
    help: [...new Set(track.upgrades)]
      .map((id) => `${upgradeOf(id).name} ${LEVELS[levelOf(track.upgrades, id)]!}`.replace(/ I$/, ''))
      .concat(combosOf(track.upgrades).map((c) => `★ ${c.name}`))
      .join(', ') || 'No upgrades',
    action,
  };
}

export interface Panel {
  title: string;
  /** Colours the title: good news, bad news, or money in the bank. */
  tone?: 'good' | 'bad' | 'gold';
  body: string;
  cards?: Card[];
  /** Focus this card instead of the first button. */
  focusCard?: number;
  /** Anything richer than text, shown under it. */
  content?: HTMLElement;
  /** What to do now, right above the choices. */
  prompt?: string;
  /** The first is the main one unless it says otherwise. Gold is for banking. */
  buttons: {
    label: string; action: (button: HTMLButtonElement) => void; quiet?: boolean; gold?: boolean;
    disabled?: boolean;
    /** What the browser's back button does here. */
    back?: boolean;
  }[];
  /** How many steps the browser's back button is from the title. Left out: 1. */
  depth?: number;
  /** Small print under the buttons. */
  note?: string;
  /** The title screen: the arena shows through behind it. */
  home?: boolean;
  /** The buttons that lead to controls, sound and screen settings. */
  showSettings?: boolean;
  /**
   * Set when the panel interrupts play: ignores input for a moment and leaves the
   * buttons unfocused, so mashing dash or fire cannot choose for you.
   */
  afterPlay?: boolean;
}

/** How much is left of an ultimate that lasts, 0 to 1. */
export const ultimateRunning = (game: Game): number => {
  const { ultimate } = game.model;
  return ultimate === 'nova' ? 0 : game.ultimateLeft / ULTIMATE[ultimate].ticks;
};

/** HUD and menus in plain HTML. Only touches the DOM when a value changes. */
export class Ui {
  private readonly panel = el('panel');
  private readonly count = el('countdown');
  private shown = new Map<string, string>();
  private armedAt = 0;
  private cards: HTMLButtonElement[] = [];
  /** Whether the title screen is up. */
  home = false;
  private depth = 0;
  private backButton: HTMLButtonElement | null = null;
  /** After another screen has come up, or none. */
  onChange = (): void => {};

  constructor() {
    // Even an ignored click would focus a card, and the next Space would then pick it.
    this.panel.addEventListener('pointerdown', (e) => {
      if (performance.now() < this.armedAt) e.preventDefault();
    });
    addEventListener('keydown', (e) => {
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
      if (!this.panel.hidden && !this.panel.inert && i >= 0 && !e.repeat && this.cards[i]?.querySelector('.card-key')) {
        this.cards[i]!.click();
      }
    });
  }

  bindSound(sound: {
    volume: number; muted: boolean; music: boolean;
    setVolume(v: number): void; toggleMute(): void; toggleMusic(): void;
  }): void {
    const slider = el<HTMLInputElement>('volume');
    const mute = el<HTMLButtonElement>('mute');
    const music = el<HTMLButtonElement>('music');
    const sync = () => {
      slider.value = String(Math.round((sound.muted ? 0 : sound.volume) * 100));
      el('volume-value').textContent = `${slider.value}%`;
      mute.textContent = sound.muted ? 'Unmute' : 'Mute';
      music.textContent = sound.music ? 'On' : 'Off';
      music.setAttribute('aria-pressed', String(sound.music));
      this.set('hud-muted', sound.muted ? 'Muted (M)' : '');
    };
    music.addEventListener('click', () => {
      sound.toggleMusic();
      sync();
    });
    slider.addEventListener('input', () => {
      sound.setVolume(Number(slider.value) / 100);
      sync();
    });
    const toggle = () => {
      sound.toggleMute();
      sync();
    };
    mute.addEventListener('click', toggle);
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyM' && !e.repeat) toggle();
    });
    sync();
  }

  show(p: Panel): void {
    // The lobby comes up again with every change, and must not jump then.
    const fresh = this.panel.hidden || el('panel-title').textContent !== p.title;
    // The name is the game: your past self, then you.
    el('panel-title').replaceChildren(
      ...(p.title === 'Yesterme' ? [make('span', 'past', 'Yester'), 'me'] : [p.title]),
    );
    el('panel-title').className = p.tone ?? '';
    el('panel-body').textContent = p.body;
    el('panel-prompt').textContent = p.prompt ?? '';
    el('panel-note').textContent = p.note ?? '';
    el('menu-links').hidden = !p.showSettings;
    this.armedAt = performance.now() + (p.afterPlay ? GUARD_MS : 0);
    this.panel.classList.toggle('guarded', !!p.afterPlay);

    this.home = !!p.home;
    this.panel.classList.toggle('home', this.home);

    this.setCards(p.cards ?? []);

    el('panel-content').replaceChildren(...(p.content ? [p.content] : []));

    this.depth = p.home ? 0 : p.depth ?? 1;
    this.backButton = null;
    const buttons = p.buttons.map(({ label, action, quiet, gold, disabled, back }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = gold ? 'action gold' : quiet ? 'action quiet' : 'action';
      b.textContent = label;
      b.disabled = !!disabled;
      b.addEventListener('click', this.once(() => action(b)));
      if (back) this.backButton = b;
      return b;
    });
    el('buttons').replaceChildren(...buttons);

    this.panel.hidden = false;
    // Without scrolling: on a small phone that would hide the title.
    if (fresh) this.panel.scrollTop = 0;
    const first = p.afterPlay ? this.panel : p.focusCard === undefined ? buttons[0] : this.cards[p.focusCard];
    first?.focus({ preventScroll: true });
    this.onChange();
  }

  /** How deep the panel on screen is, or null while there is none. */
  get panelDepth(): number | null {
    return this.panel.hidden ? null : this.depth;
  }

  /** The same as the button on screen that goes back, if there is one. */
  back(): void {
    this.backButton?.click();
  }

  /** Nothing happens before the panel is ready, or after it has gone. */
  private once(action: () => void): () => void {
    return () => {
      if (this.panel.hidden || performance.now() < this.armedAt) return;
      action();
    };
  }

  /** Also by itself, when another choice on the same panel changes them. */
  setCards(cards: readonly Card[]): void {
    this.cards = cards.map((c, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `card ${c.kind ?? ''}`;
      card.append(
        ...(c.extraPicture ? [make('span', 'pictures', c.picture, c.extraPicture)] : [c.picture]),
        make('span', 'card-name', c.name),
        ...(c.kind ? [make('span', 'card-kind',
          `${KIND_NAMES[c.kind]} · ${c.level === 1 ? 'New' : `Level ${LEVELS[c.level ?? 1]!}`}`)] : []),
        make('span', 'card-help', c.help),
        ...(c.notes?.length ? [make('span', 'card-notes', ...c.notes)] : []),
        ...(c.ghost === undefined ? [] : [
          make('span', c.ghost ? 'card-ghost' : 'card-ghost none',
            make('span', 'card-label', 'Your ghosts'), c.ghost ?? 'Gain nothing from this.'),
        ]),
        ...(c.keyed ? [make('span', 'card-key', String(i + 1))] : []),
      );
      if (c.color) card.style.setProperty('--path', c.color);
      card.addEventListener('click', this.once(c.action));
      return card;
    });
    el('cards').replaceChildren(...this.cards);
    el('cards').hidden = this.cards.length === 0;
    el('cards').classList.toggle('pair', this.cards.length < 3);
    el('cards').classList.toggle('many', this.cards.length > 3);
    el('cards').classList.toggle('crowded', this.cards.length > 4);
  }

  /** Changes the small print by itself. */
  note(text: string): void {
    el('panel-note').textContent = text;
  }

  hide(): void {
    this.panel.hidden = true;
    this.home = false;
    (document.activeElement as HTMLElement | null)?.blur();
    this.onChange();
  }

  /** Red edges, while time is slow after losing a heart. */
  hurt(on: boolean): void {
    el('frame').classList.toggle('hurting', on);
  }

  countdown(text: string): void {
    if (this.count.textContent !== text) this.count.textContent = text;
  }

  hideHud(): void {
    el('hud').hidden = true;
    el('hud-foot').hidden = true;
    el('arena').classList.remove('slow');
    el('frame').classList.remove('boss');
  }

  private showUpgrades(ids: Picks, twists: readonly TwistId[] = [], arena: ArenaId | null = null): void {
    const key = `${arena}|${twists.join()}|${ids.join()}`;
    if (this.shown.get('upgrades') === key) return;
    this.shown.set('upgrades', key);
    const combos = combosOf(ids);
    // One row is all there is. The pause screen has every name.
    el('hud-upgrades').classList.toggle('many', new Set(ids).size + combos.length + twists.length > 6);
    el('hud-upgrades').replaceChildren(...(arena ? [arenaChip(arena)] : []), ...twists.map(twistChip), ...chipsFor(ids), ...combos.map(comboChip));
  }

  /** The tutorial has no HUD, only this one reminder of why you keep shooting. */
  autoFire(key: string | null): void {
    this.set('hud-auto', key ? `Auto-fire on (${key})` : '');
    this.showUpgrades([]);
    this.set('hud-streak', '');
    el('hud-ult').hidden = true;
    el('hud-foot').hidden = false;
  }

  hud(game: Game, autoFireKey: string | null): void {
    this.set('hud-auto', autoFireKey ? `Auto-fire on (${autoFireKey})` : '');
    el('hud-foot').hidden = false;
    el('hud').hidden = false;
    const hearts = Math.max(0, game.player.hearts);
    const seconds = Math.ceil((game.roundTicks - game.tick) / TICK_RATE);
    if (this.set('hearts-left', '♥'.repeat(hearts))) el('hud-hearts').ariaLabel = `${hearts} hearts`;
    this.set('hearts-lost', '♥'.repeat(Math.max(0, game.maxHearts - hearts)));
    const { timed } = game.mode;
    this.set('hud-round', game.mode.id === 'rush' ? `Boss ${game.round} of ${game.mode.final}`
      : !timed ? (game.boss ? 'Boss fight' : 'Cores smashed')
      : game.boss ? `Round ${game.round}: boss` : `Round ${game.round}`);
    el('frame').classList.toggle('boss', !!game.boss);
    // Endless counts up what you have done, not down what is left.
    this.set('hud-time', timed ? String(seconds) : game.mode.id === 'rush' ? clockText(game.clock, false) : game.boss ? '' : points(game.depth));
    this.set('hud-streak', game.streak >= 2
      ? `Streak ${game.streak}${game.streakBonus ? `: +${Math.round(game.streakBonus * 100)}% points` : ''}` : '');
    this.set('hud-points', points(game.score));
    this.set('hud-mult', `×${Math.round(game.multiplier * 100) / 100}`);
    const selves = game.ghosts.filter((g) => g.role === 'self' && g.alive).length;
    const { boss } = game;
    const { reversed } = game.laws;
    const reached = game.progress >= game.quota;
    const done = boss ? boss.defeated : reached && !reversed;
    this.set(
      'hud-cores',
      !boss ? `${reversed ? 'Past self: ' : ''}${game.progress} / ${game.quota}${reversed ? '' : timed ? ' cores' : ' to upgrade'}`
        : boss.defeated ? 'Beaten!'
        : boss.titan ? boss.titan.goal
        : boss.shadow ? 'Outlive your shadow!'
        : game.bossStunned ? 'Stunned: hit it now!'
        : selves > 0 ? `Break ${selves} ${selves === 1 ? 'ghost' : 'ghosts'}`
        : 'Break the heart!',
    );
    el('goal-bar').hidden = !!boss;
    el('goal-fill').style.transform = `scaleX(${boss ? 0 : Math.min(1, game.progress / game.quota)})`;
    const ready = game.charge >= ULTIMATE.charge;
    el('hud-ult').hidden = false;
    const { name } = ULTIMATES[game.model.ultimate];
    const running = game.ultimateLeft > 0;
    this.set('ult-label', ready ? `Press E: ${name}` : name);
    el('hud-ult').classList.toggle('ready', ready || running);
    el('ult-fill').style.transform = `scaleX(${running ? ultimateRunning(game) : game.charge / ULTIMATE.charge})`;
    this.showUpgrades(game.player.upgrades, game.twists.map((t) => t.id), game.arena?.id);
    el('hud-goal').classList.toggle('theirs', reversed);
    el('hud-goal').classList.toggle('met', done);
    el('hud-time').classList.toggle('low', seconds <= (boss ? 10 : 5) && !done);
    el('arena').classList.toggle('slow', game.status === 'playing' && (game.slowTicks > 0 || game.ownRate === 0 || game.stopped));
  }

  /** True if the text changed. */
  private set(id: string, text: string): boolean {
    if (this.shown.get(id) === text) return false;
    this.shown.set(id, text);
    el(id).textContent = text;
    return true;
  }
}
