import { ARENAS, ARENA_IDS, type ArenaId } from '../config/arenas';
import { BOOSTERS, type BoosterId } from '../config/shop';
import { SHIPS, ULTIMATES, type ShipId } from '../config/ships';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '../config/weapons';
import { creditsChip, make } from './dom';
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

/** Your ship, your weapon, one booster and in Classic the arena, above the difficulties. Boosters are paid for when the run starts. */
export function loadoutPicker(packed: Packed, openShop: () => void, changed: () => void = () => {}): HTMLElement {
  const root = make('div', 'loadout-picker');
  const button = (text: string, on: boolean, action: () => void, disabled = false): HTMLButtonElement => {
    const b = make('button', on ? 'on' : '', text) as HTMLButtonElement;
    b.type = 'button';
    b.disabled = disabled;
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => {
      action();
      draw(text);
    });
    return b;
  };
  function draw(focus?: string): void {
    const w = loadWallet();
    const model = SHIPS[packed.ship];
    const booster = BOOSTERS.find((b) => b.id === packed.booster);
    const { arena, weapon } = packed;
    const go = (to: ArenaId | null) => () => {
      packed.arena = to;
      saveArena(to);
      changed();
    };
    const shop = make('button', 'to-shop', w.ships.length > 1 ? 'Shop' : 'Get more in the shop') as HTMLButtonElement;
    shop.type = 'button';
    shop.addEventListener('click', openShop);
    root.replaceChildren(
      make('div', 'pack-row', make('span', 'pack-label', 'Ship'),
        ...w.ships.map((id) => button(SHIPS[id].name, id === packed.ship, () => {
          packed.ship = id;
          saveWallet(takeShip(loadWallet(), id)!);
        })), shop, creditsChip(w.credits)),
      ...(weapon === undefined ? [] : [make('div', 'pack-row', make('span', 'pack-label', 'Weapon'),
        ...WEAPON_IDS.map((id) => button(WEAPONS[id].name, id === weapon, () => {
          packed.weapon = id;
          saveWeapon(id);
        })))]),
      make('div', 'pack-row', make('span', 'pack-label', 'Booster'),
        button('None', !booster, () => (packed.booster = null)),
        ...BOOSTERS.map((b) => button(`${b.name}: ${b.price}`, b === booster, () => (packed.booster = b.id), b.price > w.credits))),
      ...(arena === undefined ? [] : [make('div', 'pack-row', make('span', 'pack-label', 'Arena'),
        button('Plain', arena === null, go(null)),
        ...ARENA_IDS.map((id) => button(ARENAS[id].name, id === arena, go(id))))]),
      make('p', 'pack-note', `${model.name}: ${shipFacts(model).toLowerCase()}. ${ULTIMATES[model.ultimate].name}: ${ULTIMATES[model.ultimate].help}`,
        ...(weapon ? [make('span', 'pack-booster', ` ${WEAPONS[weapon].name}: ${WEAPONS[weapon].help} ${WEAPONS[weapon].ghost}`)] : []),
        ...(booster ? [make('span', 'pack-booster', ` ${booster.name}: ${booster.help.toLowerCase()}, for one run.`)] : []),
        ...(arena ? [make('span', 'pack-booster', ` ${ARENAS[arena].name}: ${ARENAS[arena].help} Score ×${ARENAS[arena].pay}.`)] : [])),
    );
    if (focus) [...root.querySelectorAll('button')].find((b) => b.textContent === focus)?.focus();
  }
  draw();
  return root;
}
