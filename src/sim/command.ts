/** One tick of player input: 6 button bits, 10 aim bits, then the ultimate. Grabbing comes after the bits only online uses. */
export const BTN = {
  up: 1, down: 2, left: 4, right: 8, fire: 16, dash: 32, ultimate: 1 << 16, grab: 1 << 20,
} as const;

const BUTTONS = 63 | BTN.ultimate | BTN.grab;

export const packCommand = (buttons: number, aim: number): number =>
  (buttons & BUTTONS) | ((aim & 1023) << 6);

export const commandAim = (cmd: number): number => (cmd >> 6) & 1023;

/** Online, a command has 20 bits: on top are a choice from 1 to 3, and a mark for somebody who has left. */
const SLOT = 17;
export const GONE = 1 << 19;
export const withSlot = (cmd: number, slot: number): number => cmd | ((slot & 3) << SLOT);
export const slotOf = (cmd: number): number => (cmd >> SLOT) & 3;
