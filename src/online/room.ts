import { ONLINE_MODES, ONLINE_VERSION, areAttacks, FIRST_ATTACKS, isOnlineMode } from '../config/online';
import type { Profile, Setup } from '../net/talk';
import type { Plan } from '../sim/online/fight';
import { tidyName } from '../ui/storage';

/** What a friend's phone says about them. It may be older or newer than this one, so nothing is taken for granted. */
export function readProfile(p: Partial<Profile> | null | undefined): Profile | null {
  if (!p || typeof p.page !== 'number') return null;
  return {
    page: p.page, name: tidyName(String(p.name ?? '')) || 'Friend', version: Number(p.version), busy: p.busy === true,
    attacks: areAttacks(p.attacks) ? p.attacks : [...FIRST_ATTACKS],
  };
}

export function readSetup(s: Partial<Setup> | null | undefined): Setup | null {
  if (!s || !isOnlineMode(s.mode)) return null;
  return { mode: s.mode, boss: Number(s.boss), right: Array.isArray(s.right) ? s.right.map(Number) : [] };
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
  if (people.length < 2) return 'Waiting for your friends to open the link.';
  return `${name} is for ${who}. There are ${people.length} of you.`;
}

export function planFor(setup: Setup, people: readonly Profile[], seed: number): Plan {
  const sides = sidesOf(setup, people);
  return { mode: setup.mode, seed, sides, attacks: setup.mode === 'boss' ? people[sides.indexOf(0)]!.attacks : [] };
}

/** Two friends of the same name need telling apart. */
export function distinctNames(people: readonly Profile[]): string[] {
  const names = people.map((p) => p.name);
  return names.map((name, i) => (names.indexOf(name) === i ? name : `${name} ${names.slice(0, i + 1).filter((n) => n === name).length}`));
}
