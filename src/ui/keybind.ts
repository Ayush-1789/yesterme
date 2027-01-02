import type { FireKey } from '../input/input';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Why a key cannot be used, or null if it can. */
export function keyProblem(e: { code: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): string | null {
  const taken: Record<string, string> = {
    Space: 'dashes', ShiftLeft: 'dashes', ShiftRight: 'dashes',
    KeyE: 'is the ultimate', KeyQ: 'is the ultimate', KeyM: 'mutes', KeyP: 'pauses', KeyR: 'restarts', KeyF: 'catches bullets',
    Digit1: 'picks an upgrade', Digit2: 'picks an upgrade', Digit3: 'picks an upgrade',
  };
  if (/^(Key[WASD]|Arrow\w+)$/.test(e.code)) return 'That key moves you. Try another.';
  if (taken[e.code]) return `That key ${taken[e.code]}. Try another.`;
  // Ctrl with W would close the tab in the middle of a round, and F5 would reload it.
  const browser = /^(Control|Alt|Meta|OS|ContextMenu|CapsLock|Tab|Enter|F\d|$)/.test(e.code);
  if (browser || e.ctrlKey || e.altKey || e.metaKey) return 'Your browser needs that key. Try another.';
  return null;
}

/** The name printed on the key, whatever the keyboard layout. */
const keyName = (e: KeyboardEvent): string =>
  e.key.length === 1 ? e.key.toUpperCase() : e.key.replace(/([a-z])([A-Z])/g, '$1 $2');

/** Lets the player choose a keyboard key for shooting, or remove it again. */
export function bindFireKey(current: FireKey | null, onChange: (key: FireKey | null) => void): void {
  const choose = el<HTMLButtonElement>('fire-key');
  const remove = el<HTMLButtonElement>('fire-key-remove');
  const note = el('fire-key-note');
  let key = current;
  let listening = false;

  const render = (message = '') => {
    choose.textContent = listening ? 'Press a key…' : (key?.label ?? 'Choose a key');
    choose.classList.toggle('listening', listening);
    remove.hidden = !key || listening;
    note.textContent = message || (listening ? 'Esc to cancel'
      : key ? 'Hold to shoot, tap for auto-fire' : 'Optional, instead of the mouse button');
    el('help-fire').hidden = !key;
    // Chosen before R restarted and F caught bullets: shooting keeps the key.
    el('help-restart').hidden = key?.code === 'KeyR';
    el('help-grab').hidden = key?.code === 'KeyF';
    el('help-fire-key').textContent = key?.label ?? '';
  };
  const stop = () => {
    listening = false;
    render();
  };
  const set = (next: FireKey | null) => {
    key = next;
    onChange(next);
    stop();
  };

  choose.addEventListener('click', () => {
    listening = true;
    render();
  });
  choose.addEventListener('blur', () => listening && stop());
  remove.addEventListener('click', () => {
    set(null);
    choose.focus();
  });
  // Captured first, so the key being chosen does not also pause, mute or press a button.
  addEventListener('keydown', (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') {
      stop();
      return;
    }
    const problem = keyProblem(e);
    if (problem) render(problem);
    else set({ code: e.code, label: keyName(e) });
  }, { capture: true });
  render();
}
