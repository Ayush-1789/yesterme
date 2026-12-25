import { BOOSTERS, type BoosterId } from '../config/shop';
import { SHIPS, ULTIMATES, type ShipId } from '../config/ships';
import { creditsChip, make } from './dom';
import { shipFacts } from './shop';
import { loadWallet, saveWallet } from './storage';
import { takeShip } from './wallet';

/** What you take along on the next run. */
export interface Packed {
  ship: ShipId;
  booster: BoosterId | null;
}

/** Your ship and one booster, above the difficulties. Boosters are paid for when the run starts. */
export function loadoutPicker(packed: Packed, openShop: () => void): HTMLElement {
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
    const shop = make('button', 'to-shop', w.ships.length > 1 ? 'Shop' : 'Get more in the shop') as HTMLButtonElement;
    shop.type = 'button';
    shop.addEventListener('click', openShop);
    root.replaceChildren(
      make('div', 'pack-row', make('span', 'pack-label', 'Ship'),
        ...w.ships.map((id) => button(SHIPS[id].name, id === packed.ship, () => {
          packed.ship = id;
          saveWallet(takeShip(loadWallet(), id)!);
        })), shop, creditsChip(w.credits)),
      make('div', 'pack-row', make('span', 'pack-label', 'Booster'),
        button('None', !booster, () => (packed.booster = null)),
        ...BOOSTERS.map((b) => button(`${b.name}: ${b.price}`, b === booster, () => (packed.booster = b.id), b.price > w.credits))),
      make('p', 'pack-note', `${model.name}: ${shipFacts(model).toLowerCase()}. ${ULTIMATES[model.ultimate].name}: ${ULTIMATES[model.ultimate].help}`,
        ...(booster ? [make('span', 'pack-booster', ` ${booster.name}: ${booster.help.toLowerCase()}, for one run.`)] : [])),
    );
    if (focus) [...root.querySelectorAll('button')].find((b) => b.textContent === focus)?.focus();
  }
  draw();
  return root;
}
