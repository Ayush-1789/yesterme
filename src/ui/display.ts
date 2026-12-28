import { goFullscreen } from './fullscreen';
import { loadShake, saveShake } from './storage';

const el = (id: string): HTMLElement => document.getElementById(id)!;

export function bindShake(renderer: { shakes: boolean }): void {
  const button = el('shake');
  const sync = () => {
    button.textContent = renderer.shakes ? 'On' : 'Off';
    button.setAttribute('aria-pressed', String(renderer.shakes));
  };
  renderer.shakes = loadShake();
  button.addEventListener('click', () => {
    renderer.shakes = !renderer.shakes;
    saveShake(renderer.shakes);
    sync();
  });
  sync();
}

/** onLeave runs when full screen ends, since the Esc press that ends it never reaches the game. */
export function bindFullscreen(onLeave: () => void): void {
  const button = el('fullscreen');
  const shortcut = el('go-fullscreen');
  // iPhones, and pages embedded without permission, cannot do this at all.
  el('fullscreen-row').hidden = !document.fullscreenEnabled;
  button.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    void goFullscreen();
  });
  // On computers it is on the title too. Phones are asked as soon as the game opens.
  shortcut.hidden = !document.fullscreenEnabled;
  shortcut.addEventListener('click', () => void goFullscreen());
  document.addEventListener('fullscreenchange', () => {
    shortcut.hidden = !document.fullscreenEnabled || !!document.fullscreenElement;
    button.textContent = document.fullscreenElement ? 'Turn off' : 'Turn on';
    if (!document.fullscreenElement) onLeave();
  });
}
