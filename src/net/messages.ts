/** What a phone and the server say to each other as JSON. The match itself travels as bytes, see packet.ts. */
export interface Player {
  seat: number;
  /** Changes whenever that player opens or reloads the page. */
  page: number;
}

export type ServerMessage =
  | { t: 'welcome'; seat: number }
  /** Everyone in the room who is connected right now. */
  | { t: 'players'; players: Player[] }
  /** From another player. */
  | { t: 'signal'; data: unknown }
  | { t: 'talk'; data: unknown }
  | { t: 'beat' }
  | { t: 'full' };

export type ClientMessage =
  | { t: 'signal'; data: unknown }
  | { t: 'talk'; data: unknown }
  /** Asks for an answer, to see that the connection still works. */
  | { t: 'beat' };

export const ROOM_SEATS = 4;
/**
 * The first byte of what goes through the server says who it is for: one bit for each seat in the
 * room. The server takes it off again.
 */
export const forSeats = (seats: readonly number[], bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const all = new Uint8Array(bytes.length + 1);
  all[0] = seats.reduce((mask, seat) => mask | (1 << seat), 0);
  all.set(bytes, 1);
  return all;
};

export const ROOM_CODE = /^[A-Z2-9]{6}$/;
/** Without I, O, 0 and 1, which look alike. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
