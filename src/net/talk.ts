import type { ExtraAttackId, OnlineArenaId, OnlineModeId } from '../config/online';
import type { ShipId } from '../config/ships';
import type { Plan } from '../sim/online/fight';

/** To set up a direct connection between two players. to and from are pages. */
export type Signal = { attempt: number; to: number; from: number } & (
  | { offer: string }
  | { answer: string }
  | { candidate: RTCIceCandidateInit }
);

/** What players tell each other around a match. */
export type Talk =
  | { k: 'me'; me: Profile }
  | { k: 'setup'; setup: Setup }
  /** players: whose page has which place in the match. */
  | { k: 'start'; id: number; plan: Plan; players: number[] }
  /** which: its place in EMOTES. */
  | { k: 'emote'; page: number; which: number };

export interface Profile {
  /** Below zero for a computer player. */
  page: number;
  name: string;
  version: number;
  /** In a match right now. */
  busy: boolean;
  /** What they would play with as the boss. */
  attacks: ExtraAttackId[];
  ship: ShipId;
  /** Wants to go again after a match. */
  again: boolean;
}

/** What the host has chosen. */
export interface Setup {
  mode: OnlineModeId;
  /** The page of whoever is the boss. */
  boss: number;
  /** The pages of those on the right in Heist. */
  right: number[];
  /** How many computer players the host asked for. A mode may need more or fewer, see botsIn. */
  bots: number;
  arena: OnlineArenaId | null;
}
