/** Everything credits can do. Prices are starting guesses: about 25 credits for an average game. */
export const CREDITS = {
  /** Points you keep for each credit. */
  pointsEach: 1000,
  /** An extra heart after a round, times the number of the next round. */
  heartPerRound: 10,
} as const;

export const creditsFor = (points: number): number => Math.floor(points / CREDITS.pointsEach);
export const heartPrice = (nextRound: number): number => CREDITS.heartPerRound * nextRound;

/** Used up by one run. */
export type BoosterId = 'reroll' | 'headStart' | 'wide';
export interface Booster {
  id: BoosterId;
  name: string;
  help: string;
  price: number;
}
export const BOOSTERS: readonly Booster[] = [
  { id: 'reroll', name: 'Reroll', help: 'Swap one set of upgrades for new ones', price: 20 },
  { id: 'headStart', name: 'Head start', help: 'Begin with your ultimate charged', price: 20 },
  { id: 'wide', name: 'Wide choice', help: 'Pick your Origin from 5 upgrades', price: 30 },
];
/** Cards to choose your Origin from, with Wide choice. */
export const WIDE_OFFERS = 5;

/** Where a look goes. You wear one of each at a time. */
export type LookSlot = 'colour' | 'trail' | 'ghosts' | 'effect' | 'death';
export const LOOK_SLOTS: Readonly<Record<LookSlot, string>> = {
  colour: 'Colours', trail: 'Trails', ghosts: 'Ghosts', effect: 'Ship effects', death: 'Death effects',
};

/** Looks nobody can buy. */
export type Feat = 'hardWin' | 'allCombos';
export const FEATS: Readonly<Record<Feat, string>> = {
  hardWin: 'Beat the round 10 boss on Hard',
  allCombos: 'Unlock all 8 combos, over as many runs as you like',
};

export type LookId =
  | 'jade' | 'sky' | 'mint' | 'lavender' | 'comet' | 'stardust' | 'hollow' | 'wisp'
  | 'pulsar' | 'supernova' | 'glitch' | 'crown' | 'constellation';

/** Only changes how things appear. */
export interface ShopLook {
  id: LookId;
  slot: LookSlot;
  name: string;
  help: string;
  /** In credits, or what you have to do for it. */
  price: number | Feat;
  /** For colours. Kept away from what ghosts, enemies and cores use. */
  color?: number;
}
export const LOOKS: readonly ShopLook[] = [
  { id: 'jade', slot: 'colour', name: 'Jade', help: 'Bright green-blue', price: 100, color: 0x2fffc3 },
  { id: 'sky', slot: 'colour', name: 'Sky', help: 'Deep sky blue', price: 100, color: 0x45b4ff },
  { id: 'mint', slot: 'colour', name: 'Mint', help: 'Pale green', price: 100, color: 0xc4ffe4 },
  { id: 'lavender', slot: 'colour', name: 'Lavender', help: 'Pale violet', price: 100, color: 0xd6caff },
  { id: 'comet', slot: 'trail', name: 'Comet', help: 'A long glowing tail', price: 300 },
  { id: 'stardust', slot: 'trail', name: 'Stardust', help: 'Sparks that drift and twinkle', price: 300 },
  { id: 'hollow', slot: 'ghosts', name: 'Hollow', help: 'Your ghosts are bare outlines', price: 300 },
  { id: 'wisp', slot: 'ghosts', name: 'Wisp', help: 'Your ghosts have ragged tails', price: 300 },
  { id: 'pulsar', slot: 'effect', name: 'Pulsar', help: 'Rings of light beat out from your ship', price: 750 },
  { id: 'crown', slot: 'effect', name: 'Crown', help: 'A golden crown turns around your ship', price: 'hardWin' },
  { id: 'constellation', slot: 'effect', name: 'Constellation', help: 'Eight stars circle you, one for each combo', price: 'allCombos' },
  { id: 'supernova', slot: 'death', name: 'Supernova', help: 'You go out in a giant blast', price: 750 },
  { id: 'glitch', slot: 'death', name: 'Glitch', help: 'You break up into bars of static', price: 750 },
];
const BY_ID = new Map(LOOKS.map((l) => [l.id, l]));
export const lookOf = (id: LookId): ShopLook => BY_ID.get(id)!;
export const isLook = (id: unknown): id is LookId => BY_ID.has(id as LookId);
