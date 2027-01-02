import { TICK_RATE } from './balance';
import type { Crowd } from './modes';
import type { UpgradeId } from './upgrades';

const sec = (s: number) => Math.round(s * TICK_RATE);
const perSec = (v: number) => v / TICK_RATE;

export type TwistId =
  | 'blackout' | 'shrink' | 'lasers' | 'lava' | 'hole' | 'bounce'
  | 'oneBullet' | 'frozen' | 'hotCore' | 'noGuns' | 'twins' | 'hunted'
  | 'mirror' | 'rewind' | 'swap' | 'echo' | 'reversal';

export interface TwistInfo {
  id: TwistId;
  name: string;
  /** What changes and what can hurt you, for the card. */
  help: string;
  /** One line while you play. */
  hint: string;
  /** Your own ghosts are the enemy: in Twist only in rounds 3, 6 and 9. */
  ghosts: boolean;
  /** 1 to 3. Harder ones pay more and come later. */
  danger: 1 | 2 | 3;
  enemies: Crowd['kinds'];
  /** Added to the size of the crowd. */
  extra?: number;
  /** Times the quota: some of them slow you down. */
  quota?: number;
  /** Would be unfair or pointless together. Listed on one side only. */
  clashes?: readonly TwistId[];
  /** Upgrades that do nothing under it. Never on offer when the whole run is about this twist. */
  useless?: readonly UpgradeId[];
  /** Makes no sense against a boss. */
  notForBoss?: boolean;
  /** Brings a weapon of its own, or takes yours away: whatever you chose stays at home. */
  ownWeapon?: boolean;
}

export const TWISTS: readonly TwistInfo[] = [
  {
    id: 'blackout', name: 'Blackout', danger: 2, ghosts: false,
    help: 'You see only a small circle. Cores glow for a moment, and some glows are fake. Hidden mines light up when you get close.',
    hint: 'Remember where the cores glowed', quota: 0.7,
    enemies: { lurker: 4, mine: 1 }, clashes: ['lava', 'hole', 'noGuns', 'oneBullet'],
  },
  {
    id: 'shrink', name: 'Shrinking arena', danger: 2, ghosts: false,
    help: 'Electric walls close in and destroy the cores beside them. Each core you smash pushes them back a little.',
    hint: 'Smash cores to push the walls back',
    enemies: { chaser: 6, sniper: 1 }, clashes: ['lava', 'hole', 'hunted'],
  },
  {
    id: 'lasers', name: 'Laser grid', danger: 2, ghosts: false,
    help: 'Beams sweep across the cores after a warning line. Each has one gap, and they get faster with every core.',
    hint: 'Slip through the gaps, or dash through the beam',
    enemies: { thief: 2, chaser: 1 }, clashes: ['twins', 'lava', 'hole'],
  },
  {
    id: 'lava', name: 'Lava floor', danger: 2, ghosts: false,
    help: 'Tiles flash, then burn for the rest of the round, and so does any core on them. Safe ground runs out.',
    hint: 'Flashing tiles are about to burn',
    enemies: { chaser: 6 }, clashes: ['hole', 'twins'],
  },
  {
    id: 'hole', name: 'Black hole', danger: 2, ghosts: false,
    help: 'It pulls in you, bullets and enemies. Up close it takes two dashes to escape. If it swallows you, you lose a heart.',
    hint: 'Inside the ring you need to dash', quota: 0.9,
    enemies: { sniper: 3 }, clashes: ['twins', 'noGuns'],
  },
  {
    id: 'bounce', name: 'Double bounce', danger: 2, ghosts: false,
    help: 'Every bullet bounces twice and slows down each time. After a bounce, your own can hit you too.',
    hint: 'Bounce shots into their backs, but mind your own',
    enemies: { shielder: 4, chaser: 1 },
  },
  {
    id: 'oneBullet', name: 'One bullet', danger: 3, ghosts: false, ownWeapon: true,
    help: 'You have one powerful shot that goes through everything. Then you must pick it up again.',
    hint: 'Fetch your bullet before a Thief does', extra: -1, quota: 0.42,
    enemies: { chaser: 4, thief: 1 }, clashes: ['hotCore', 'noGuns', 'twins'],
    useless: ['split', 'rapid', 'tail'],
  },
  {
    id: 'frozen', name: 'Frozen time', danger: 1, ghosts: false,
    help: 'Everything but the clock stops when you stand still. There are more enemies, and their bullets are faster.',
    hint: 'Stand still to think, but the clock runs on',
    enemies: { chaser: 6, sniper: 3 }, extra: 2, clashes: ['hotCore'],
  },
  {
    id: 'hotCore', name: 'Hot core', danger: 3, ghosts: false, ownWeapon: true,
    help: 'Your gun is gone. Throw a ticking core and catch it again. Hit something to cool it before it explodes. The timer gets shorter with each throw.',
    hint: 'Hit something before it explodes', quota: 0.75,
    enemies: { splitter: 4 }, clashes: ['noGuns', 'twins'],
    useless: ['ricochet', 'split', 'piercer', 'rapid', 'seeker', 'tail', 'heavy'],
  },
  {
    id: 'noGuns', name: 'No guns', danger: 3, ghosts: false, ownWeapon: true,
    help: 'Smash things by dashing through them. Cores have spinning spikes with one gap. A hit refills your dash, a miss doesn’t.',
    hint: 'Dash into the gap. Fire dashes where you aim', quota: 0.65,
    enemies: { chaser: 5, shielder: 2 }, clashes: ['twins'],
    useless: ['ricochet', 'split', 'piercer', 'longshot', 'rapid', 'seeker', 'tail', 'heavy'],
  },
  {
    id: 'twins', name: 'Twins', danger: 3, ghosts: false,
    help: 'You steer two mirrored ships. Each smashes only cores of its own colour, and a hit on either costs a heart.',
    hint: 'Diamonds are yours, round cores are your twin’s', quota: 0.9,
    enemies: { chaser: 6 },
  },
  {
    id: 'hunted', name: 'Hunted', danger: 2, ghosts: false,
    help: 'A ghost you can’t kill chases you, faster with every core you smash. Lure it into a mine to stun it.',
    hint: 'Lure the Hunter into a mine',
    enemies: { hunter: 1, mine: 1 },
  },
  {
    id: 'mirror', name: 'Mirror', danger: 2, ghosts: true,
    help: 'A ghost copies you live from the opposite side of the arena. Every shot you fire, it fires back at you.',
    hint: 'Your mirror shoots whenever you do', enemies: {},
  },
  {
    id: 'rewind', name: 'Rewind', danger: 2, ghosts: true,
    help: 'Your ghosts play their rounds backwards. Their bullets fly back to them, so shots come from behind you.',
    hint: 'Bullets fly back to your ghosts', enemies: {},
  },
  {
    id: 'swap', name: 'Swap', danger: 1, ghosts: true,
    help: 'Killing a ghost teleports you to where it died, and the others fire there a moment later.',
    hint: 'After a kill, move at once', enemies: {},
  },
  {
    id: 'echo', name: 'Echo', danger: 1, ghosts: true,
    help: 'A copy of you follows 3 seconds behind. It repeats your shots and takes cores from you. It can’t be killed.',
    hint: 'Never retrace your steps', enemies: {},
  },
  {
    id: 'reversal', name: 'Role reversal', danger: 3, ghosts: true,
    help: 'Now you are the ghost. Stop your past self from meeting its quota. It has the upgrades you had, and it shoots back.',
    hint: 'Break it, or take its cores first', enemies: {}, notForBoss: true,
  },
];

export const isTwist = (id: unknown): id is TwistId => TWISTS.some((t) => t.id === id);

const BY_ID = new Map(TWISTS.map((t) => [t.id, t]));
export const twistOf = (id: TwistId): TwistInfo => BY_ID.get(id)!;

export const clash = (a: TwistId, b: TwistId): boolean =>
  !!twistOf(a).clashes?.includes(b) || !!twistOf(b).clashes?.includes(a);

/** What one choice pays, as a share of the normal score. Two twists add up. */
const PAY = { 1: 0.25, 2: 0.5, 3: 1 } as const;
export const payOf = (ids: readonly TwistId[]): number =>
  ids.reduce((sum, id) => sum + PAY[twistOf(id).danger], 1);

export const isGhostRound = (round: number): boolean => round % 3 === 0;
export const isDoubleRound = (round: number): boolean => round % 5 === 0;

/** One or two twists for a round, as a single choice. */
export type TwistPick = readonly TwistId[];

/**
 * Two choices for a round, the easier one first. Nothing you have already played comes
 * back, and wherever possible one of the two is harder and so pays more.
 */
export function offerTwists(round: number, used: readonly TwistId[], next: () => number): TwistPick[] {
  const pool = TWISTS.filter((t) => t.ghosts === isGhostRound(round) && !used.includes(t.id)).map((t) => t.id);
  const shuffled: TwistId[] = [];
  while (pool.length > 0) shuffled.push(...pool.splice(Math.floor(next() * pool.length), 1));
  let choices: TwistPick[] = shuffled.map((id) => [id]);
  if (isDoubleRound(round)) {
    choices = shuffled.flatMap((a, i) => shuffled.slice(i + 1).filter((b) => !clash(a, b)).map((b) => [a, b]));
  } else if (!isGhostRound(round)) {
    // The hardest ones wait, and the easiest are gone by the end. Both only if there is a choice.
    const fits = choices.filter(([id]) => {
      const { danger } = twistOf(id!);
      return round < 3 ? danger < 3 : round > 6 ? danger > 1 : true;
    });
    if (fits.length > 1) choices = fits;
  }
  const first = choices[0]!;
  const others = choices.slice(1);
  const fresh = others.filter((c) => !c.some((id) => first.includes(id)));
  const second = fresh.find((c) => payOf(c) !== payOf(first))
    ?? others.find((c) => payOf(c) !== payOf(first)) ?? fresh[0] ?? others[0];
  const both = second ? [first, second] : [first];
  return both.sort((a, b) => payOf(a) - payOf(b));
}

/** Who you face in a Twist round. Ghost rounds and the boss bring your own ghosts instead. */
export function twistCrowd(round: number, twists: readonly TwistId[]): Crowd {
  const kinds: Crowd['kinds'] = {};
  let extra = 0;
  for (const t of twists.map(twistOf)) {
    for (const [id, most] of Object.entries(t.enemies) as [keyof typeof kinds, number][]) {
      kinds[id] = Math.max(kinds[id] ?? 0, most);
    }
    extra += t.extra ?? 0;
  }
  return { kinds, size: Math.max(2, ([2, 2, 3, 3, 4, 4, 5, 6][round - 1] ?? 6) + extra), tough: Math.floor(round / 3) };
}

/** Every number of every twist. Distances are pixels, times are ticks, aim is in steps. */
export const TWIST = {
  blackout: {
    light: 150, flash: 215, mines: 7, glowEvery: sec(0.9), glow: sec(0.6), fakes: 0.3,
  },
  shrink: { close: sec(17), pushBack: 0.05, startAfter: sec(1), titanMost: 0.6, maxX: 390, maxY: 205, beside: [36, 84], knock: 12 },
  lasers: {
    every: sec(3.5), first: sec(1.5), warn: sec(1), speed: perSec(190), perCore: 0.02, fastest: 1.7, gap: 190, width: 7,
    /** From this round on, two at a time. */
    crossed: 5,
  },
  lava: { tile: 80, every: sec(0.38), warn: sec(1.6), most: 0.55, atCores: 0.2, first: sec(0.8) },
  hole: {
    /** Inside this ring it pulls harder than you can fly. */
    ring: 185, mouth: 30, strongest: 1.4, grows: 7, most: 230, cores: [120, 290], orbit: 0.9, sinks: 0.22,
    bullets: 26, enemies: 0.22, safeFor: sec(1.6),
  },
  bounce: { times: 2, keeps: 0.7, range: 1.6, rangeAfter: 560 },
  oneBullet: { damage: 6, range: 1.7, pickUp: 22, radius: 12, fromHole: 30 },
  frozen: { pace: 1.35 },
  hotCore: {
    fuse: sec(4), perThrow: 5, least: sec(1.8), speed: perSec(820), out: 390, radius: 13, catch: 22,
    damage: 3, blast: 120, back: sec(1.1),
  },
  noGuns: { damage: 5, reach: 9, refill: 6, safe: 14, spikes: 27, gap: 340, spin: 5, knock: 13 },
  hunted: { mines: 6 },
  mines: { apart: 130, fromYou: 210, fuse: sec(0.45), back: sec(4), radius: 92, damage: 0 },
  mirror: { hp: 14, back: sec(4), first: sec(1), clear: 170 },
  rewind: { warn: sec(0.45) },
  swap: { after: sec(0.6), safe: sec(0.6) },
  echo: { delay: sec(3) },
  reversal: {
    hp: 15, hpPerRound: 3, speed: perSec(205), quota: (round: number) => 14 + (round * 2) / 3,
    back: sec(3.2), every: 14, near: 170, reach: 360, seesYou: 320, turn: 26, attends: sec(3), toYou: sec(1.2),
  },
} as const;
