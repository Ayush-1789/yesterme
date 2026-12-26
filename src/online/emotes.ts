/** Quick ones for friends who are not on a call. The keys sit right under the ones that steer. */
export const EMOTES = [
  { face: '😂', name: 'Laugh', code: 'KeyZ', key: 'Z' },
  { face: '😎', name: 'Too easy', code: 'KeyX', key: 'X' },
  { face: '😱', name: 'Shock', code: 'KeyC', key: 'C' },
  { face: '😡', name: 'Angry', code: 'KeyV', key: 'V' },
  { face: '👍', name: 'Well played', code: 'KeyB', key: 'B' },
  { face: '👋', name: 'Bye bye', code: 'KeyN', key: 'N' },
] as const;

/** How long one is shown, and how soon the next one may follow. */
export const EMOTE_MS = { shown: 2500, apart: 700 } as const;
