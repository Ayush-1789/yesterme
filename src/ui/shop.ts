import {
  FEATS, LOOKS, LOOK_SLOTS, type LookId, type LookSlot, type ShopLook,
} from '../config/shop';
import { SHIPS, SHIP_IDS, ULTIMATES, type ShipId, type ShipModel } from '../config/ships';
import { COMBOS } from '../config/upgrades';
import { css } from '../render/looks';
import { copyText, creditsChip, make, plural, svg } from './dom';
import {
  loadAllBests, loadRivals, loadStreak, loadWallet, mergeBests, saveRivals, saveStreak, saveWallet,
} from './storage';
import { backupCode, readBackup, takeLook, takeShip, type Wallet } from './wallet';

const SHIP = 'M20 12 4 3l4 9-4 9Z';
/** Each ship's ultimate as a 24 by 24 line icon. */
export const SHIP_ICONS: Record<ShipId, string> = {
  dart: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.5 2.5M16.5 16.5 19 19M19 5l-2.5 2.5M7.5 16.5 5 19',
  drifter: 'M10 12 3 8l2 4-2 4ZM21 12l-7-4 2 4-2 4ZM12 3v3M12 10v4M12 18v3',
  longshot: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 8.5v7M14.5 8.5v7',
  phantom: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
};

const LOOK_ICONS: Record<LookId, string> = {
  jade: SHIP, sky: SHIP, mint: SHIP, lavender: SHIP,
  comet: 'M22 12l-7-4 2 4-2 4ZM2 12h12M5 9h6M5 15h6',
  stardust: 'M22 12l-7-4 2 4-2 4ZM4 6v4M2 8h4M9 14v4M7 16h4M10 6v2M9 7h2M3 15v2M2 16h2',
  hollow: 'M20 12 4 3l4 9-4 9ZM13 12 8.5 9.5l1 2.5-1 2.5Z',
  wisp: 'M20 12C15 6 10 4 8 5L2 4l4 4-4 4 4 4-4 4 6-1c2 1 7-1 12-7ZM14 10v.2M14 14v.2',
  pulsar: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21',
  crown: 'M3 18 2 7l6 4 4-7 4 7 6-4-1 11Z',
  constellation: 'M4 6v.2M10 4v.2M18 6v.2M21 13v.2M16 19v.2M9 20v.2M3 14v.2M12 11v.2M4 6l6-2 8 2 3 7-5 6-7 1-6-6Z',
  supernova: 'M12 1v22M1 12h22M5 5l14 14M19 5 5 19',
  glitch: 'M3 5h10M9 9h12M2 13h8M12 13h7M6 17h14M4 21h7',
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
  /** Flying or wearing it now. */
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

  const shipItem = (id: ShipId, w: Wallet): Item => {
    const m = SHIPS[id];
    const { name, help } = ULTIMATES[m.ultimate];
    const icon = svg('0 0 24 24', SHIP_ICONS[id]);
    return {
      icon, name: m.name, owned: w.ships.includes(id), on: w.ship === id, use: ['Fly this one', 'Your ship'],
      help: [make('span', 'ship-facts', shipFacts(m)), make('span', '', make('strong', '', `${name}: `), help)],
      price: m.price, take: (now) => takeShip(now, id),
    };
  };
  const lookItem = (l: ShopLook, w: Wallet): Item => {
    const icon = svg('0 0 24 24', LOOK_ICONS[l.id]);
    if (l.color !== undefined) icon.style.color = css(l.color);
    const found = l.price === 'allCombos' ? ` (${w.combos.length} of ${COMBOS.length} so far)` : '';
    return {
      icon, name: l.name, help: [l.help], owned: w.looks.includes(l.id), on: w.wearing[l.slot] === l.id,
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
    code.value = backupCode(w, loadAllBests(), loadStreak(), loadRivals());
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
    const items = tab === 'ships' ? SHIP_IDS.map((id) => shipItem(id, w))
      : LOOKS.filter((l) => slots.includes(l.slot)).map((l) => lookItem(l, w));
    const note = tab === 'ships' ? 'Your ghosts fly your ship too, with its speed and range. Everyone flies the Dart in the daily challenge.'
      : tab === 'effects' ? `${LOOK_SLOTS.effect} go around your ship. ${LOOK_SLOTS.death} play when you lose your last heart.`
      : tab === 'backup' ? '' : 'Looks are yours for good, work on any ship and never change how you play.';
    root.replaceChildren(
      make('div', 'shop-top', tabs, creditsChip(w.credits)),
      tab === 'backup' ? backup(w) : make('div', `items n${items.length}`, ...items.map((i) => card(i, w))),
      make('p', 'shop-note', note),
    );
    if (focus) {
      [...root.querySelectorAll('button')]
        .find((b) => (b.querySelector('.item-name') ?? b).textContent === focus)?.focus();
    }
  }
  draw();
  return root;
}
