import { ARENA, PLAYER, TICK_RATE, ULTIMATE } from '../config/balance';
import type { Difficulty, DifficultyId } from '../config/difficulty';
import { UPGRADES, type UpgradeId, type UpgradeKind } from '../config/upgrades';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';
import { el, make, points, svg } from './dom';

const DANGER: Record<DifficultyId, { ships: number; color: string; pitch: string }> = {
  easy: { ships: 1, color: '#8fe0a4', pitch: 'Slower bullets, smaller quotas and more time for bosses.' },
  medium: { ships: 2, color: '#ffd166', pitch: 'The game as it was meant to be.' },
  hard: { ships: 3, color: '#ff6b78', pitch: 'Faster bullets, bigger quotas and less time for bosses.' },
};

export function difficultyCard(d: Difficulty, best: number, action: () => void): Card {
  const { ships, color, pitch } = DANGER[d.id];
  const path = Array.from({ length: ships }, (_, i) => `M${21 + i * 22} 12 ${5 + i * 22} 4l4 8-4 8Z`).join('');
  const picture = svg(`0 0 ${ships * 22 + 2} 24`, path, 'ships');
  return {
    picture, name: d.name, color, keyed: true, action,
    help: make('span', '', pitch,
      make('span', 'card-fact', `Score ×${d.scoreScale}`),
      make('span', 'card-fact', best ? `Your best: ${points(best)}` : 'Not played yet')),
  };
}

const upgrade = (id: UpgradeId) => UPGRADES.find((u) => u.id === id)!;

/** Matches the fade-in of .guarded in style.css. */
const GUARD_MS = 800;

/** 24 by 24 line icons, one per upgrade. */
const ICONS: Record<UpgradeId, string> = {
  ricochet: 'M3 5 12 19 21 5M21 5h-5M21 5v5',
  split: 'M4 12h16M4 12 19 5M4 12l15 7',
  blast: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  piercer: 'M2 12h19M17 8l4 4-4 4M8 6v12M13 6v12',
  bulletTime: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 3',
  mines: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 3v4M12 17v4M3 12h4M17 12h4',
  orbital: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4M20 12a8 8 0 1 1-4-6.9M16 2v4h4',
  longshot: 'M2 12h20M18 8l4 4-4 4M2 8v8M7 10v4M12 10v4',
  rapid: 'M3 6l6 6-6 6M9 6l6 6-6 6M15 6l6 6-6 6',
  seeker: 'M3 20C3 11 9 7 16 7M12 3l4 4-4 4M20 5v4M18 7h4',
  tail: 'M12 12h10M18 8l4 4-4 4M12 12H2M6 8l-4 4 4 4',
  shield: 'M12 3 20 6v6c0 5-4 8-8 9-4-1-8-4-8-9V6Z',
  glass: 'M12 3 21 12 12 21 3 12ZM12 3 9 11l4 3-1 7',
};

const KIND_NAMES = { weapon: 'Weapon', dash: 'Dash', defence: 'Defence' } as const;

/** Icon and name in the colour of its kind. */
const upgradeChip = (id: UpgradeId): HTMLElement => {
  const u = upgrade(id);
  return make('span', `chip ${u.kind}`, svg('0 0 24 24', ICONS[id]), make('span', 'chip-name', u.name));
};

export const upgradeChips = (ids: readonly UpgradeId[]): HTMLElement =>
  make('div', 'chips', ...ids.map(upgradeChip));

/** A big choice with a picture. */
export interface Card {
  picture: SVGSVGElement;
  name: string;
  help: Node | string;
  kind?: UpgradeKind;
  /** What your ghosts gain. Null: nothing. Left out: not about ghosts. */
  ghost?: string | null;
  color?: string;
  /** Number key shortcut. Off for ghosts, whose own numbers would clash with it. */
  keyed?: boolean;
  action: () => void;
}

export function upgradeCard(id: UpgradeId, action: () => void): Card {
  const u = upgrade(id);
  return {
    picture: svg('0 0 24 24', ICONS[id]), name: u.name, help: u.help, kind: u.kind,
    ghost: u.ghost, keyed: true, action,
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
    help: track.upgrades.map((id) => upgrade(id).name).join(', ') || 'No upgrades', action,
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
  }[];
  /** Small print under the buttons. */
  note?: string;
  /** The buttons that lead to controls, sound and screen settings. */
  showSettings?: boolean;
  /**
   * Set when the panel interrupts play: ignores input for a moment and leaves the
   * buttons unfocused, so mashing dash or fire cannot choose for you.
   */
  afterPlay?: boolean;
}

/** HUD and menus in plain HTML. Only touches the DOM when a value changes. */
export class Ui {
  private readonly panel = el('panel');
  private readonly count = el('countdown');
  private shown = new Map<string, string>();
  private armedAt = 0;
  private cards: HTMLButtonElement[] = [];

  constructor() {
    // Even an ignored click would focus a card, and the next Space would then pick it.
    this.panel.addEventListener('pointerdown', (e) => {
      if (performance.now() < this.armedAt) e.preventDefault();
    });
    addEventListener('keydown', (e) => {
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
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

    const once = (action: () => void) => () => {
      if (this.panel.hidden || performance.now() < this.armedAt) return;
      action();
    };
    this.cards = (p.cards ?? []).map((c, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `card ${c.kind ?? ''}`;
      card.append(
        c.picture,
        make('span', 'card-name', c.name),
        ...(c.kind ? [make('span', 'card-kind', KIND_NAMES[c.kind])] : []),
        make('span', 'card-help', c.help),
        ...(c.ghost === undefined ? [] : [
          make('span', c.ghost ? 'card-ghost' : 'card-ghost none',
            make('span', 'card-label', 'Your ghosts'), c.ghost ?? 'Gain nothing from it.'),
        ]),
        ...(c.keyed ? [make('span', 'card-key', String(i + 1))] : []),
      );
      if (c.color) card.style.setProperty('--path', c.color);
      card.addEventListener('click', once(c.action));
      return card;
    });
    el('cards').replaceChildren(...this.cards);
    el('cards').hidden = this.cards.length === 0;
    el('cards').classList.toggle('many', this.cards.length > 3);
    el('cards').classList.toggle('crowded', this.cards.length > 4);

    el('panel-content').replaceChildren(...(p.content ? [p.content] : []));

    const buttons = p.buttons.map(({ label, action, quiet, gold }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = gold ? 'action gold' : quiet ? 'action quiet' : 'action';
      b.textContent = label;
      b.addEventListener('click', once(() => action(b)));
      return b;
    });
    el('buttons').replaceChildren(...buttons);

    this.panel.hidden = false;
    if (p.afterPlay) this.panel.focus();
    else (p.focusCard === undefined ? buttons[0] : this.cards[p.focusCard])?.focus();
  }

  hide(): void {
    this.panel.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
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

  private showUpgrades(ids: readonly UpgradeId[]): void {
    const key = ids.join();
    if (this.shown.get('upgrades') === key) return;
    this.shown.set('upgrades', key);
    el('hud-upgrades').replaceChildren(...ids.map(upgradeChip));
  }

  /** The tutorial has no HUD, only this one reminder of why you keep shooting. */
  autoFire(key: string | null): void {
    this.set('hud-auto', key ? `Auto-fire on (${key})` : '');
    this.showUpgrades([]);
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
    this.set('hearts-lost', '♥'.repeat(Math.max(0, PLAYER.hearts - hearts)));
    this.set('hud-round', game.boss ? `Round ${game.round}: boss` : `Round ${game.round}`);
    el('frame').classList.toggle('boss', !!game.boss);
    this.set('hud-time', String(seconds));
    this.set('hud-points', points(game.score));
    this.set('hud-mult', `×${game.multiplier}`);
    const selves = game.ghosts.filter((g) => g.role === 'self' && g.alive).length;
    const { boss } = game;
    const done = boss ? boss.defeated : game.progress >= game.quota;
    this.set(
      'hud-cores',
      !boss ? `${game.progress} / ${game.quota} cores`
        : boss.defeated ? 'Beaten!'
        : boss.shadow ? 'Outlive your shadow!'
        : game.bossStunned ? 'Stunned: hit it now!'
        : selves > 0 ? `Break ${selves} ${selves === 1 ? 'ghost' : 'ghosts'}`
        : 'Break the heart!',
    );
    el('goal-bar').hidden = !!boss;
    el('goal-fill').style.transform = `scaleX(${boss ? 0 : Math.min(1, game.progress / game.quota)})`;
    const ready = game.charge >= ULTIMATE.charge;
    el('hud-ult').hidden = false;
    this.set('ult-label', ready ? 'Press E' : 'Ultimate');
    el('hud-ult').classList.toggle('ready', ready);
    el('ult-fill').style.transform = `scaleX(${game.charge / ULTIMATE.charge})`;
    this.showUpgrades(game.player.upgrades);
    el('hud-goal').classList.toggle('met', done);
    el('hud-time').classList.toggle('low', seconds <= (boss ? 10 : 5) && !done);
    el('arena').classList.toggle('slow', game.status === 'playing' && game.slowTicks > 0);
  }

  /** True if the text changed. */
  private set(id: string, text: string): boolean {
    if (this.shown.get(id) === text) return false;
    this.shown.set(id, text);
    el(id).textContent = text;
    return true;
  }
}
