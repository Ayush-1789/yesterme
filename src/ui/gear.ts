import { ARENAS, ARENA_IDS, type ArenaId } from '../config/arenas';
import { BOOSTERS, type BoosterId } from '../config/shop';
import { SHIPS, ULTIMATES, type ShipId } from '../config/ships';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '../config/weapons';
import type { IconId } from '../render/icons';
import { ARENA_ICONS, BOOSTER_ICONS, SHIP_LOOKS, WEAPON_ICONS, css } from '../render/looks';
import { creditsChip, icon, make } from './dom';
import { shipFacts } from './shop';
import { loadWallet, saveArena, saveWallet, saveWeapon } from './storage';
import { takeShip } from './wallet';

/** What you take along on the next run. */
export interface Packed {
  ship: ShipId;
  booster: BoosterId | null;
  /** Where to play. Left out: this mode decides. */
  arena?: ArenaId | null;
  /** Left out: this run is played without one of your own. */
  weapon?: WeaponId;
}

interface Choice {
  key: string;
  icon: IconId;
  name: string;
  on: boolean;
  color?: string;
  price?: number;
  disabled?: boolean;
  take: () => void;
}

/**
 * Your ship, your weapon, one booster and in Classic the arena. Boosters are paid for when the
 * run starts. changed: something else was chosen.
 */
export function gearPicker(packed: Packed, openShop: () => void, changed: () => void = () => {}): HTMLElement {
  const root = make('div', 'gear');

  const slot = (name: string, help: string, choices: readonly Choice[], ...extra: Node[]): HTMLElement => {
    const tiles = choices.map((c) => {
      const b = make('button', 'gear-tile', icon(c.icon), make('span', '', c.name),
        ...(c.price ? [make('span', 'gear-price', `${c.price} credits`)] : [])) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.key = c.key;
      b.disabled = !!c.disabled;
      b.setAttribute('aria-pressed', String(c.on));
      if (c.color) b.style.setProperty('--path', c.color);
      b.addEventListener('click', () => {
        c.take();
        changed();
        draw(c.key);
      });
      return b;
    });
    const row = make('div', 'gear-tiles', ...tiles);
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    return make('div', 'gear-slot', make('div', 'gear-head', make('strong', '', name), ...extra), row, make('p', 'gear-help', help));
  };

  function draw(focus?: string): void {
    const w = loadWallet();
    const { arena, weapon } = packed;
    const model = SHIPS[packed.ship];
    const ultimate = ULTIMATES[model.ultimate];
    const booster = BOOSTERS.find((b) => b.id === packed.booster);
    const shop = make('button', 'gear-shop', w.ships.length > 1 ? 'Shop' : 'Get more in the shop') as HTMLButtonElement;
    shop.type = 'button';
    shop.addEventListener('click', openShop);
    const goTo = (to: ArenaId | null) => () => {
      packed.arena = to;
      saveArena(to);
    };
    root.replaceChildren(
      slot('Ship', `${shipFacts(model)}. ${ultimate.name}: ${ultimate.help}`, w.ships.map((id): Choice => ({
        key: id, icon: SHIP_LOOKS[id].icon, name: SHIPS[id].name, on: id === packed.ship,
        take: () => {
          packed.ship = id;
          saveWallet(takeShip(loadWallet(), id)!);
        },
      })), shop),
      ...(weapon === undefined ? [] : [slot('Weapon', `${WEAPONS[weapon].help} ${WEAPONS[weapon].ghost}`, WEAPON_IDS.map((id) => ({
        key: id, icon: WEAPON_ICONS[id], name: WEAPONS[id].name, on: id === weapon,
        take: () => {
          packed.weapon = id;
          saveWeapon(id);
        },
      })))]),
      slot('Booster', booster ? `${booster.help}, for one run.` : 'A little help for one run. You pay when it starts.', [
        { key: 'no-booster', icon: 'cancel', name: 'None', on: !booster, take: () => { packed.booster = null; } },
        ...BOOSTERS.map((b): Choice => ({
          key: b.id, icon: BOOSTER_ICONS[b.id], name: b.name, on: b === booster, price: b.price, disabled: b.price > w.credits,
          take: () => { packed.booster = b.id; },
        })),
      ], creditsChip(w.credits)),
      ...(arena === undefined ? [] : [slot('Arena', arena ? `${ARENAS[arena].help} Score ×${ARENAS[arena].pay}.` : 'Nothing but you, the cores and your ghosts.', [
        { key: 'plain', icon: 'square', name: 'Plain', on: arena === null, take: goTo(null) },
        ...ARENA_IDS.map((id): Choice => ({
          key: id, icon: ARENA_ICONS[id], name: ARENAS[id].name, on: id === arena, color: css(ARENAS[id].color), take: goTo(id),
        })),
      ])]),
    );
    if (focus) root.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus();
  }
  draw();
  return root;
}
