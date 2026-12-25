export type ShipId = 'dart' | 'drifter' | 'longshot' | 'phantom';
export type UltimateId = 'nova' | 'decoy' | 'stop' | 'betrayal';

/** What you fly. Your ghosts fly the same one, so a better ship makes better ghosts. */
export interface ShipModel {
  id: ShipId;
  name: string;
  /** In credits. */
  price: number;
  /** Times the numbers in balance.ts. */
  speed: number;
  range: number;
  ultimate: UltimateId;
}

export const SHIPS: Readonly<Record<ShipId, ShipModel>> = {
  dart: { id: 'dart', name: 'Dart', price: 0, speed: 1, range: 1, ultimate: 'nova' },
  drifter: { id: 'drifter', name: 'Drifter', price: 150, speed: 1.08, range: 0.9, ultimate: 'decoy' },
  longshot: { id: 'longshot', name: 'Longshot', price: 400, speed: 0.95, range: 1.2, ultimate: 'stop' },
  phantom: { id: 'phantom', name: 'Phantom', price: 750, speed: 1.05, range: 1.1, ultimate: 'betrayal' },
};

/** The free one. Everybody flies it in the daily challenge. */
export const FIRST_SHIP: ShipId = 'dart';

export const SHIP_IDS = Object.keys(SHIPS) as ShipId[];
export const isShip = (id: unknown): id is ShipId => SHIP_IDS.some((known) => known === id);

/** Numbers are in ULTIMATE in balance.ts. */
export const ULTIMATES: Readonly<Record<UltimateId, { name: string; help: string }>> = {
  nova: { name: 'Nova', help: 'Clears every bullet and blasts everything near you.' },
  decoy: { name: 'Decoy', help: 'For 4 seconds, everything attacks a fake you. Then it blows up.' },
  stop: { name: 'Time stop', help: 'Everything freezes for 3 seconds while you move and shoot. Nothing can hurt you.' },
  betrayal: { name: 'Betrayal', help: 'The nearest enemy fights for you for 5 seconds. If there is none, a copy of you does.' },
};
