import {
  FEATS, LOOKS, LOOK_SLOTS, lookOf, type LookId, type LookSlot, type ShopLook,
} from '../config/shop';
import { SHIPS, SHIP_IDS, ULTIMATES, type ShipModel } from '../config/ships';
import { COMBOS } from '../config/upgrades';
import type { IconId } from '../render/icons';
import { SHIP_LOOKS, ULTIMATE_ICONS, css } from '../render/looks';
import { copyText, creditsChip, icon, make, plural, points } from './dom';
import { shipStage } from './showcase';
import {
  loadAllBests, loadAllTimes, loadRivals, loadStreak, loadWallet, mergeBests, mergeTimes, saveRivals, saveStreak, saveWallet,
} from './storage';
import { backupCode, readBackup, takeLook, takeShip, type Wallet } from './wallet';

const LOOK_ICONS: Record<Exclude<LookId, 'jade' | 'sky' | 'mint' | 'lavender'>, IconId> = {
  comet: 'comet-spark', stardust: 'sparkles', hollow: 'holosphere', wisp: 'spectre', pulsar: 'star-satellites',
  crown: 'crown', constellation: 'stars-stack', supernova: 'exploding-planet', glitch: 'tv',
};

const TABS = {
  ships: 'Ships', colour: 'Colours', trail: 'Trails', ghosts: 'Ghosts', effects: 'Effects', backup: 'Backup',
} as const;
type Tab = keyof typeof TABS;
const EFFECTS: readonly LookSlot[] = ['effect', 'death'];

const share = (times: number): string =>
  (times === 1 ? 'normal' : `${times > 1 ? '+' : '−'}${Math.round(Math.abs(times - 1) * 100)}%`);

/** Speed, range and ultimate in words, for the shop and the screen before a run. */
export const shipFacts = (m: ShipModel): string => `Speed ${share(m.speed)}, range ${share(m.range)}`;

interface Item {
  icon: SVGSVGElement;
  name: string;
  help: (Node | string)[];
  owned: boolean;
  /** Wearing it now. */
  on: boolean;
  /** What the bottom line says for one you have, and for one you wear. */
  use: [string, string];
  /** Null: not for sale. */
  price: number | null;
  /** How to get one that is not for sale. */
  feat?: string;
  /** Null: nothing happened, for lack of credits. */
  take: (w: Wallet) => Wallet | null;
}

/** The shop, as one element that redraws itself. changed: something was bought or put on. */
export function shopScreen(changed: (bought: boolean) => void): HTMLElement {
  const root = make('div', 'shop');
  let tab: Tab = 'ships';
  /** Costs credits, so it takes a second tap. */
  let asking: string | null = null;

  /** One ship at a time. Yours comes first. */
  let shown = SHIP_IDS.indexOf(loadWallet().ship);
  const showcase = (w: Wallet): HTMLElement => {
    const id = SHIP_IDS[shown]!;
    const m = SHIPS[id];
    const { colour } = w.wearing;
    const stage = shipStage(id, css((colour && lookOf(colour).color) ?? 0x7df9ff));
    const turn = (by: number, name: string, sign: string) => {
      const b = make('button', 'stage-turn', sign) as HTMLButtonElement;
      b.type = 'button';
      b.setAttribute('aria-label', name);
      b.addEventListener('click', () => {
        shown = (shown + by + SHIP_IDS.length) % SHIP_IDS.length;
        asking = null;
        draw(sign);
      });
      return b;
    };
    const meter = (name: string, times: number) => make('div', 'stage-meter', make('span', '', name),
      make('span', 'stage-bar', Object.assign(make('span'), { style: `width: ${Math.round(((times - 0.7) / 0.6) * 100)}%` })), make('span', '', share(times)));
    const owned = w.ships.includes(id);
    const on = w.ship === id;
    const short = m.price - w.credits;
    const take = make('button', `action${on ? ' quiet' : asking === id ? ' gold' : ''}`,
      on ? 'Your ship' : owned ? 'Fly this one' : short > 0 ? `${points(m.price)} credits, ${points(short)} to go`
        : asking === id ? `Tap again to pay ${m.price}` : `Buy for ${m.price} credits`) as HTMLButtonElement;
    take.type = 'button';
    take.disabled = on || (!owned && short > 0);
    take.addEventListener('click', () => {
      if (!owned && asking !== id) asking = id;
      else {
        asking = null;
        const next = takeShip(loadWallet(), id);
        if (next) {
          saveWallet(next);
          changed(!owned);
        }
      }
      draw('take');
    });
    take.dataset.focus = 'take';
    const dots = make('div', 'stage-dots', ...SHIP_IDS.map((_, i) => make('span', i === shown ? 'on' : '')));
    dots.setAttribute('aria-hidden', 'true');
    const root = make('div', 'stage', turn(-1, 'Previous ship', '‹'),
      make('div', 'stage-left', stage.ship, make('strong', 'stage-name', m.name), dots),
      make('div', 'stage-right',
        make('div', 'stage-ultimate', icon(ULTIMATE_ICONS[m.ultimate]), make('span', '', 'Ultimate: ', make('strong', '', ULTIMATES[m.ultimate].name))),
        stage.demo, meter('Speed', m.speed), meter('Range', m.range), take),
      turn(1, 'Next ship', '›'));
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') root.querySelectorAll<HTMLButtonElement>('.stage-turn')[e.key === 'ArrowLeft' ? 0 : 1]!.click();
    });
    return root;
  };
  const lookItem = (l: ShopLook, w: Wallet): Item => {
    // Colours are shown on the ship you fly.
    const picture = icon(l.color === undefined ? LOOK_ICONS[l.id as keyof typeof LOOK_ICONS] : SHIP_LOOKS[w.ship].icon);
    if (l.color !== undefined) picture.style.color = css(l.color);
    const found = l.price === 'allCombos' ? ` (${w.combos.length} of ${COMBOS.length} so far)` : '';
    return {
      icon: picture, name: l.name, help: [l.help], owned: w.looks.includes(l.id), on: w.wearing[l.slot] === l.id,
      use: ['Put on', 'On. Tap to take off'],
      price: typeof l.price === 'number' ? l.price : null,
      ...(typeof l.price === 'string' ? { feat: FEATS[l.price] + found } : {}),
      take: (now) => takeLook(now, l.id),
    };
  };

  const card = (item: Item, w: Wallet): HTMLElement => {
    const { price } = item;
    const short = price === null ? 0 : price - w.credits;
    const state = item.on ? item.use[1] : item.owned ? item.use[0]
      : price === null ? item.feat!
      : short > 0 ? `${price} credits, ${short} to go`
      : asking === item.name ? `Tap again to pay ${price}` : `Buy for ${price}`;
    const b = make('button', `item${item.on ? ' on' : ''}${!item.owned && (price === null || short > 0) ? ' locked' : ''}${
      asking === item.name ? ' asking' : ''}`,
      item.icon, make('span', 'item-name', item.name), make('span', 'item-help', ...item.help),
      make('span', 'item-state', state)) as HTMLButtonElement;
    b.type = 'button';
    b.setAttribute('aria-pressed', String(item.on));
    b.addEventListener('click', () => {
      if (!item.owned && price !== null && short <= 0 && asking !== item.name) {
        asking = item.name;
        draw(item.name);
        return;
      }
      asking = null;
      const next = item.take(loadWallet());
      if (next) {
        saveWallet(next);
        changed(!item.owned);
      }
      draw(item.name);
    });
    return b;
  };

  const backup = (w: Wallet): HTMLElement => {
    const code = make('textarea', 'backup-code') as HTMLTextAreaElement;
    code.readOnly = true;
    code.rows = 3;
    code.value = backupCode(w, loadAllBests(), loadStreak(), loadRivals(), loadAllTimes());
    code.setAttribute('aria-label', 'Your backup code');
    const copy = make('button', 'action quiet', 'Copy code') as HTMLButtonElement;
    copy.type = 'button';
    copy.addEventListener('click', () => {
      void copyText(code.value).then((ok) => (copy.textContent = ok ? 'Copied' : 'Could not copy'));
    });
    const field = make('textarea', 'backup-code') as HTMLTextAreaElement;
    field.rows = 3;
    field.placeholder = 'Paste a backup code here';
    field.setAttribute('aria-label', 'Backup code to restore');
    field.spellcheck = false;
    // Typing here must not pause, mute or pick anything.
    field.addEventListener('keydown', (e) => e.stopPropagation());
    const note = make('span', 'backup-note', '');
    note.setAttribute('role', 'status');
    const restore = make('button', 'action quiet', 'Restore') as HTMLButtonElement;
    restore.type = 'button';
    let sure = false;
    field.addEventListener('input', () => {
      sure = false;
      restore.textContent = 'Restore';
      note.textContent = '';
    });
    restore.addEventListener('click', () => {
      const found = readBackup(field.value);
      if (!found) {
        note.textContent = 'That is not a whole backup code.';
        return;
      }
      if (!sure) {
        sure = true;
        restore.textContent = 'Yes, replace';
        note.textContent = `This replaces your ${plural(w.credits, 'credit')} and what you own with ${
          plural(found.wallet.credits, 'credit')} and what the code holds. You keep the better of your best scores.`;
        return;
      }
      saveWallet(found.wallet);
      mergeBests(found.bests);
      mergeTimes(found.times);
      // Codes from before these existed have none in them.
      if (found.streak.last > loadStreak().last) saveStreak(found.streak);
      if (Object.keys(found.rivals).length) saveRivals(found.rivals);
      changed(true);
      tab = 'ships';
      draw();
    });
    return make('div', 'backup',
      make('div', '', make('strong', '', 'Save this code somewhere safe'),
        make('p', '', 'Everything is kept in this browser only. The code brings it back if that gets cleared, or on another device.'), code, copy),
      make('div', '', make('strong', '', 'Restore from a code'), note, field, restore));
  };

  function draw(focus?: string): void {
    const w = loadWallet();
    const tabs = make('div', 'shop-tabs', ...(Object.keys(TABS) as Tab[]).map((id) => {
      const b = make('button', '', TABS[id]) as HTMLButtonElement;
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(id === tab));
      b.addEventListener('click', () => {
        tab = id;
        asking = null;
        draw(TABS[id]);
      });
      return b;
    }));
    tabs.setAttribute('role', 'tablist');
    const slots: readonly LookSlot[] = tab === 'effects' ? EFFECTS : [tab as LookSlot];
    const items = LOOKS.filter((l) => slots.includes(l.slot)).map((l) => lookItem(l, w));
    const note = tab === 'ships' ? 'Your ghosts fly your ship too, with its speed and range. Everyone flies the Dart in the daily challenge.'
      : tab === 'effects' ? `${LOOK_SLOTS.effect} go around your ship. ${LOOK_SLOTS.death} play when you lose your last heart.`
      : tab === 'backup' ? '' : 'Looks are yours for good, work on any ship and never change how you play.';
    root.replaceChildren(
      make('div', 'shop-top', tabs, creditsChip(w.credits)),
      tab === 'backup' ? backup(w) : tab === 'ships' ? showcase(w) : make('div', `items n${items.length}`, ...items.map((i) => card(i, w))),
      make('p', 'shop-note', note),
    );
    if (focus) {
      [...root.querySelectorAll('button')]
        .find((b) => b.dataset.focus === focus || (b.querySelector('.item-name') ?? b).textContent === focus)?.focus();
    }
  }
  draw();
  return root;
}
