import type { ExtraAttackId, OnlineModeId } from '../config/online';
import type { Plan } from '../sim/online/fight';

/** To set up a direct connection between two players. to and from are pages. */
export type Signal = { attempt: number; to: number; from: number } & (
  | { offer: string }
  | { answer: string }
  | { candidate: RTCIceCandidateInit }
);

/** What players tell each other before a match. */
export type Talk =
  | { k: 'me'; me: Profile }
  | { k: 'setup'; setup: Setup }
  /** players: whose page has which place in the match. */
  | { k: 'start'; id: number; plan: Plan; players: number[] };

export interface Profile {
  page: number;
  name: string;
  version: number;
  /** In a match right now. */
  busy: boolean;
  /** What they would play with as the boss. */
  attacks: ExtraAttackId[];
}

/** What the host has chosen. */
export interface Setup {
  mode: OnlineModeId;
  /** The page of whoever is the boss. */
  boss: number;
  /** The pages of those on the right in Heist. */
  right: number[];
}
