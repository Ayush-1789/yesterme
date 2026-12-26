import { ATTACK_PICKS, EXTRA_ATTACKS, FIRST_ATTACKS, NET, ONLINE_MODES, ONLINE_VERSION, areAttacks, isOnlineArena, isOnlineMode } from '../config/online';
import { FIRST_SHIP, SHIP_IDS, isShip } from '../config/ships';
import type { Profile, Setup } from '../net/talk';
import type { Plan } from '../sim/online/fight';
import { tidyName } from '../ui/storage';

/** What a friend's phone says about them. It may be older or newer than this one, so nothing is taken for granted. */
export function readProfile(p: Partial<Profile> | null | undefined): Profile | null {
  if (!p || typeof p.page !== 'number' || p.page < 0) return null;
  return {
    page: p.page, name: tidyName(String(p.name ?? '')) || 'Friend', version: Number(p.version), busy: p.busy === true,
    attacks: areAttacks(p.attacks) ? p.attacks : [...FIRST_ATTACKS],
    ship: isShip(p.ship) ? p.ship : FIRST_SHIP, again: p.again === true,
  };
}

export function readSetup(s: Partial<Setup> | null | undefined): Setup | null {
  if (!s || !isOnlineMode(s.mode)) return null;
  return {
    mode: s.mode, boss: Number(s.boss), right: Array.isArray(s.right) ? s.right.map(Number) : [],
    bots: Math.max(0, Math.min(NET.players, Math.floor(Number(s.bots)) || 0)), arena: isOnlineArena(s.arena) ? s.arena : null,
  };
}

/** How many a mode can be played with, given how many people there are. */
const totals = (setup: Setup, people: number): number[] => ONLINE_MODES[setup.mode].players.filter((n) => n >= people);

/** How many computer players join: as many as asked for, or whatever the mode needs. Nobody is made to play alone with them. */
export function botsIn(setup: Setup, people: number): number {
  if (people < 1 || (people === 1 && !setup.bots)) return 0;
  const fits = totals(setup, people);
  return (fits.find((n) => n >= people + setup.bots) ?? fits.at(-1) ?? people) - people;
}

/** One more or one fewer, or the next number that works. Null if there is none. */
export function changeBots(setup: Setup, people: number, more: boolean): Setup | null {
  const now = people + botsIn(setup, people);
  const fits = totals(setup, people);
  const next = more ? fits.find((n) => n > now) : fits.filter((n) => n < now).at(-1);
  if (next !== undefined) return { ...setup, bots: next - people };
  return !more && people === 1 && now > 1 ? { ...setup, bots: 0 } : null;
}

const BOT_NAMES = ['Bolt', 'Pixel', 'Turbo'] as const;

/** Everybody who would play: the people in the room, and computer players for the empty places. */
export function everyone(setup: Setup, people: readonly Profile[]): Profile[] {
  return [...people, ...BOT_NAMES.slice(0, botsIn(setup, people.length)).map((name, i): Profile => ({
    page: -1 - i, name, version: ONLINE_VERSION, busy: false, attacks: [...FIRST_ATTACKS], ship: SHIP_IDS[(i + 1) % SHIP_IDS.length]!, again: true,
  }))];
}

/** Whose side everyone is on, with people in the order of their seats. Fixes a setup that no longer fits who is here. */
export function sidesOf(setup: Setup, people: readonly Profile[]): number[] {
  const pages = people.map((p) => p.page);
  if (setup.mode === 'possession') return pages.map((_, i) => i);
  if (setup.mode === 'boss') {
    const boss = pages.includes(setup.boss) ? setup.boss : pages[0];
    return pages.map((page) => (page === boss ? 0 : 1));
  }
  const right = pages.filter((page) => setup.right.includes(page));
  if (right.length * 2 === pages.length) return pages.map((page) => (right.includes(page) ? 1 : 0));
  return pages.map((_, i) => i % 2);
}

/** The next way to split everybody up: another boss, or other teams. */
export function nextSides(setup: Setup, people: readonly Profile[]): Setup {
  const pages = people.map((p) => p.page);
  const sides = sidesOf(setup, people);
  if (setup.mode === 'boss') return { ...setup, boss: pages[(sides.indexOf(0) + 1) % pages.length]! };
  if (setup.mode === 'possession' || pages.length < 4) return setup;
  // The first player always stays, so there are three ways to pick a mate.
  const mate = pages.findIndex((_, i) => i > 0 && sides[i] === sides[0]);
  const next = mate >= 3 ? 1 : mate + 1;
  return { ...setup, right: pages.filter((_, i) => i !== 0 && i !== next) };
}

/** Why the match cannot start yet, or null. */
export function problemWith(setup: Setup, people: readonly Profile[]): string | null {
  const old = people.find((p) => p.version !== ONLINE_VERSION);
  if (old) return 'You have different versions of the game. Everybody, please reload the page.';
  const busy = people.find((p) => p.busy);
  if (busy) return `${busy.name} is still in a match.`;
  const { players, name, who } = ONLINE_MODES[setup.mode];
  if (players.includes(people.length)) return null;
  if (people.length < 2) return 'Waiting for your friends to open the link. You can also play against the computer.';
  return `${name} is for ${who}. There are ${people.length} of you.`;
}

export function planFor(setup: Setup, people: readonly Profile[], seed: number): Plan {
  const sides = sidesOf(setup, people);
  const boss = setup.mode === 'boss' ? people[sides.indexOf(0)]! : null;
  // The computer brings something else each time.
  const attacks = !boss ? [] : boss.page >= 0 ? boss.attacks
    : Array.from({ length: ATTACK_PICKS }, (_, i) => EXTRA_ATTACKS[(seed + i) % EXTRA_ATTACKS.length]!);
  return { mode: setup.mode, seed, sides, attacks, ships: people.map((p) => p.ship), arena: setup.arena, bots: people.map((p) => p.page < 0) };
}

/** Two friends of the same name need telling apart. */
export function distinctNames(people: readonly Profile[]): string[] {
  const names = people.map((p) => p.name);
  return names.map((name, i) => (names.indexOf(name) === i ? name : `${name} ${names.slice(0, i + 1).filter((n) => n === name).length}`));
}
