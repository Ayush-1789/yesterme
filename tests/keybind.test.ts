import { describe, expect, it } from 'vitest';
import { keyProblem } from '../src/ui/keybind';

const press = (code: string, mods = {}) =>
  keyProblem({ code, ctrlKey: false, altKey: false, metaKey: false, ...mods });

describe('choosing a shoot key', () => {
  it('allows ordinary keys', () => {
    for (const code of ['KeyG', 'KeyJ', 'KeyV', 'Digit7', 'Numpad0', 'Semicolon', 'Backslash']) {
      expect(press(code), code).toBeNull();
    }
  });

  it('refuses keys the game or the browser already uses', () => {
    for (const code of [
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'Space', 'ShiftLeft', 'KeyE', 'KeyQ', 'KeyM',
      'KeyP', 'KeyR', 'KeyF', 'Digit2', 'ControlLeft', 'AltRight', 'MetaLeft', 'Tab', 'Enter', 'F5', 'F12', '',
    ]) {
      expect(press(code), code).not.toBeNull();
    }
    expect(press('KeyG', { ctrlKey: true })).not.toBeNull();
  });
});
