/** What a phone and the server say to each other as JSON. The match itself travels as bytes, see packet.ts. */
export interface Player {
  seat: number;
  /** Changes whenever that player opens or reloads the page, which means a new match. */
  page: number;
}

export type ServerMessage =
  | { t: 'welcome'; seat: number }
  /** Everyone in the room who is connected right now. */
  | { t: 'players'; players: Player[] }
  /** From another player, to set up a direct connection. */
  | { t: 'signal'; data: unknown }
  | { t: 'beat' }
  | { t: 'full' };

export type ClientMessage =
  | { t: 'signal'; data: unknown }
  /** Asks for an answer, to see that the connection still works. */
  | { t: 'beat' };

export const ROOM_CODE = /^[A-Z2-9]{6}$/;
/** Without I, O, 0 and 1, which look alike. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
