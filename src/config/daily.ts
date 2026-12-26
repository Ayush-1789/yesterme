import type { ArenaId } from './arenas';
import { ARENAS, ARENA_IDS } from './arenas';
import type { UpgradeId, UpgradeKind } from './upgrades';

export type DailyRuleId =
  | 'double' | 'dashers' | 'quickshot' | 'twofold' | 'overload' | 'lastheart' | 'heavyweight' | 'seekers'
  | `in${Capitalize<ArenaId>}`;

/** One change to Classic on Medium, the same for everyone who plays that day. */
export interface DailyRule {
  id: DailyRuleId;
  name: string;
  help: string;
  hearts?: number;
  /** What a core counts for, towards the quota and in points. */
  coreValue?: number;
  /** What you have from the start. The first is your Origin. */
  start?: readonly UpgradeId[];
  /** The only kinds of upgrades on offer. */
  kinds?: readonly UpgradeKind[];
  /** Times the speed of everything shot at you. */
  hostilePace?: number;
  /** Levels you get with each pick. */
  levels?: number;
  /** Charge for each near miss and kill. */
  charge?: number;
  arena?: ArenaId;
}

const inArena = (id: ArenaId): DailyRule => ({
  id: `in${id[0]!.toUpperCase()}${id.slice(1)}` as DailyRuleId, name: ARENAS[id].name, help: ARENAS[id].help, arena: id,
});

export const DAILY_RULES: readonly DailyRule[] = [
  { id: 'double', name: 'Double or nothing', help: 'Every core counts twice, but you have only 2 hearts.', coreValue: 2, hearts: 2 },
  { id: 'dashers', name: 'No new weapons', help: 'Only dash and defence upgrades are on offer.', kinds: ['dash', 'defence'] },
  { id: 'quickshot', name: 'Quick shots', help: 'Everything shot at you flies 30% faster.', hostilePace: 1.3 },
  { id: 'twofold', name: 'Twofold', help: 'Every upgrade you pick gives you two levels at once. Your ghosts get them too.', levels: 2 },
  { id: 'overload', name: 'Overload', help: 'Near misses and kills charge your ultimate twice as fast.', charge: 2 },
  { id: 'lastheart', name: 'Last heart', help: 'You have a single heart, and a Shield from the start.', hearts: 1, start: ['shield'] },
  { id: 'heavyweight', name: 'Heavyweight', help: 'Everyone starts with Heavy shot as their Origin.', start: ['heavy'] },
  { id: 'seekers', name: 'Homing', help: 'Everyone starts with Seeker as their Origin.', start: ['seeker'] },
  ...ARENA_IDS.map(inArena),
];

const BY_ID = new Map(DAILY_RULES.map((r) => [r.id, r]));
export const dailyRule = (id: DailyRuleId): DailyRule => BY_ID.get(id)!;
export const isDailyRule = (id: unknown): id is DailyRuleId => BY_ID.has(id as DailyRuleId);
