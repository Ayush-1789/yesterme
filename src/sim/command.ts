/** One tick of player input in 17 bits: 6 button bits, 10 aim bits, then the ultimate. */
export const BTN = {
  up: 1, down: 2, left: 4, right: 8, fire: 16, dash: 32, ultimate: 1 << 16,
} as const;

const BUTTONS = 63 | BTN.ultimate;

export const packCommand = (buttons: number, aim: number): number =>
  (buttons & BUTTONS) | ((aim & 1023) << 6);

export const commandAim = (cmd: number): number => (cmd >> 6) & 1023;
