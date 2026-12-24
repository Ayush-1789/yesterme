import { points } from './summary';
import { ARENA, TICK_RATE, ULTIMATE } from '../config/balance';
import { UPGRADES, type UpgradeId } from '../config/upgrades';
import type { Track } from '../replay/track';
import type { Game } from '../sim/game';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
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
  glass: 'M12 3 21 12 12 21 3 12ZM12 3 9 11l4 3-1 7',
};

function svg(viewBox: string, d: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
}

function span(className: string, text: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = className;
  s.textContent = text;
  return s;
}

/** A big choice with a picture. */
export interface Card {
  picture: SVGSVGElement;
  name: string;
  help: string;
  ghost?: string;
  color?: string;
  /** Number key shortcut. Off for ghosts, whose own numbers would clash with it. */
  keyed?: boolean;
  action: () => void;
}

export function upgradeCard(id: UpgradeId, action: () => void): Card {
  const u = upgrade(id);
  return {
    picture: svg('0 0 24 24', ICONS[id]), name: u.name, help: u.help,
    ghost: `Your ghosts: ${u.ghost}`, keyed: true, action,
  };
}

/** Shows the path the ghost flies, so you can tell which one has been hurting you. */
export function ghostCard(track: Track, color: number, action: () => void): Card {
  let d = '';
  for (let i = 0; i < track.x.length; i += 12) {
    d += `${i ? 'L' : 'M'}${Math.round(track.x[i]!)} ${Math.round(track.y[i]!)}`;
  }
  const picture = svg(`0 0 ${ARENA.w} ${ARENA.h}`, d);
  picture.classList.add('path');
  return {
    picture, name: `Ghost ${track.round}`, color: `#${color.toString(16).padStart(6, '0')}`,
    help: track.upgrades.map((id) => upgrade(id).name).join(', ') || 'No upgrades', action,
  };
}

export interface Panel {
  title: string;
  body: string;
  cards?: Card[];
  /** Anything richer than text, shown under it. */
  content?: HTMLElement;
  buttons: { label: string; action: (button: HTMLButtonElement) => void; quiet?: boolean }[];
  /** Controls and volume. */
  showHelp?: boolean;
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
      if (!this.panel.hidden && i >= 0 && !e.repeat && this.cards[i]?.querySelector('.card-key')) {
        this.cards[i]!.click();
      }
    });
  }

  bindSound(sound: { volume: number; muted: boolean; setVolume(v: number): void; toggleMute(): void }): void {
    const slider = el<HTMLInputElement>('volume');
    const mute = el<HTMLButtonElement>('mute');
    const sync = () => {
      slider.value = String(Math.round((sound.muted ? 0 : sound.volume) * 100));
      mute.textContent = sound.muted ? 'Unmute' : 'Mute';
    };
    slider.addEventListener('input', () => {
      sound.setVolume(Number(slider.value) / 100);
      sync();
    });
    const toggle = () => {
      sound.toggleMute();
      sync();
      this.set('hud-muted', sound.muted ? 'Muted (M)' : '');
    };
    mute.addEventListener('click', toggle);
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyM' && !e.repeat) toggle();
    });
    this.set('hud-muted', sound.muted ? 'Muted (M)' : '');
    sync();
  }

  show(p: Panel): void {
    el('panel-title').textContent = p.title;
    el('panel-body').textContent = p.body;
    el('help').hidden = !p.showHelp;
    this.armedAt = performance.now() + (p.afterPlay ? GUARD_MS : 0);
    this.panel.classList.toggle('guarded', !!p.afterPlay);

    const once = (action: () => void) => () => {
      if (this.panel.hidden || performance.now() < this.armedAt) return;
      action();
    };
    this.cards = (p.cards ?? []).map((c, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.append(
        c.picture,
        span('card-name', c.name),
        span('card-help', c.help),
        ...(c.ghost ? [span('card-ghost', c.ghost)] : []),
        ...(c.keyed ? [span('card-key', String(i + 1))] : []),
      );
      if (c.color) card.style.setProperty('--card', c.color);
      card.addEventListener('click', once(c.action));
      return card;
    });
    el('cards').replaceChildren(...this.cards);
    el('cards').hidden = this.cards.length === 0;
    el('cards').classList.toggle('many', this.cards.length > 3);
    el('cards').classList.toggle('crowded', this.cards.length > 4);

    el('panel-content').replaceChildren(...(p.content ? [p.content] : []));

    const buttons = p.buttons.map(({ label, action, quiet }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = quiet ? 'action quiet' : 'action';
      b.textContent = label;
      b.addEventListener('click', once(() => action(b)));
      return b;
    });
    el('buttons').replaceChildren(...buttons);

    this.panel.hidden = false;
    if (p.afterPlay) this.panel.focus();
    else buttons[0]?.focus();
  }

  hide(): void {
    this.panel.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  countdown(text: string): void {
    if (this.count.textContent !== text) this.count.textContent = text;
  }

  hideHud(): void {
    el('hud').hidden = true;
    el('hud-foot').hidden = true;
    el('arena').classList.remove('slow');
  }

  hud(game: Game, autoFireKey: string | null): void {
    this.set('hud-auto', autoFireKey ? `Auto-fire on (${autoFireKey})` : '');
    el('hud-foot').hidden = false;
    el('hud').hidden = false;
    const hearts = Math.max(0, game.player.hearts);
    const seconds = Math.ceil((game.roundTicks - game.tick) / TICK_RATE);
    if (this.set('hud-hearts', '♥'.repeat(hearts))) el('hud-hearts').ariaLabel = `${hearts} hearts`;
    this.set('hud-round', `Round ${game.round}`);
    this.set('hud-time', String(seconds));
    this.set('hud-score', `${points(game.score)} ×${game.multiplier}`);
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
    const ready = game.charge >= ULTIMATE.charge;
    el('hud-ult').hidden = false;
    this.set('ult-label', ready ? 'Press E' : 'Ultimate');
    el('hud-ult').classList.toggle('ready', ready);
    el('ult-fill').style.transform = `scaleX(${game.charge / ULTIMATE.charge})`;
    this.set('hud-upgrades', game.player.upgrades.map((id) => upgrade(id).name).join('  ·  '));
    el('hud-cores').classList.toggle('met', done);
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
