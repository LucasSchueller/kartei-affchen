import { ANKI_IMPORT_DEVICE_ID, type Id, type ReviewLog } from '@kartei/core';
import { shiftDay } from '@kartei/scheduler';
import { CONSOLIDATED_STABILITY_DAYS } from './cards.js';
import { prepareLogs, windowOf, type StatsContext } from './context.js';

/**
 * Rewards (ADR 0024). Everything is derived from the review logs, so nothing has to be stored or
 * synced, and time passing never takes anything away.
 */

export const MAX_LEVEL = 1000;

/** Bananas from one level to the next: 25 at first, 100 from level 150 on, in steps of five. */
function stepAfter(level: number): number {
  return Math.round((25 + 75 * Math.min(1, level / 150)) / 5) * 5;
}

/**
 * Bananas needed for each level; the first level starts at 0. Never raise a value: levels are
 * computed from the logs, so somebody would lose one.
 */
export const LEVEL_STEPS: readonly number[] = (() => {
  const steps = [0];
  while (steps.length < MAX_LEVEL) steps.push(steps.at(-1)! + stepAfter(steps.length));
  return steps;
})();

/** Goals per badge, one star each. */
export const BADGE_GOALS = {
  days: [3, 7, 30, 100, 365],
  answers: [50, 250, 1000, 5000],
  run: [5, 10, 25, 50],
  recovered: [5, 25, 100],
  consolidated: [10, 100, 500],
  comeback: [1, 3, 10],
} as const satisfies Record<string, readonly number[]>;

export type BadgeId = keyof typeof BADGE_GOALS;
export const BADGE_IDS = Object.keys(BADGE_GOALS) as readonly BadgeId[];

const DAY_MS = 86_400_000;

/** Days without studying after which coming back is worth a badge. */
export const COMEBACK_DAYS = 7;

export interface Level {
  /** 1 to `LEVEL_STEPS.length`. */
  level: number;
  /** Bananas at which this level started. */
  from: number;
  /** Bananas for the next level, null on the last one. */
  next: number | null;
  /** Way to the next level, 0 to 1; 1 on the last level. */
  progress: number;
}

export interface Badge {
  id: BadgeId;
  count: number;
  /** Goals reached so far. */
  stars: number;
  maxStars: number;
  /** Next goal, null when all are reached. */
  next: number | null;
}

/**
 * Personal bests. `memory` is the longest time after which a card was still known, `nut` the most
 * misses in a row before a card was known after all. Later answers never
 * lower them; only answers synced in from another device can.
 */
export const RECORD_IDS = ['run', 'memory', 'nut', 'day'] as const;
export type RecordId = (typeof RECORD_IDS)[number];

/**
 * From here on a new best is worth a mention after a session. The best day has none on purpose:
 * cheering it would push towards studying too much (ADR 0024).
 */
export const RECORD_CHEER_FROM: Readonly<Partial<Record<RecordId, number>>> = {
  run: 10,
  memory: 7,
  nut: 3,
};

export interface PersonalBest {
  id: RecordId;
  /** 0 as long as there is none. */
  value: number;
  /** Study day it was reached first. */
  day: string | null;
}

export interface Rewards {
  /** One per known answer. */
  bananas: number;
  bananasToday: number;
  level: Level;
  badges: Badge[];
  records: PersonalBest[];
  /** The last seven study days, oldest first. */
  week: { day: string; active: boolean }[];
}

export function levelOf(bananas: number): Level {
  let index = 0;
  while (index + 1 < LEVEL_STEPS.length && bananas >= LEVEL_STEPS[index + 1]!) index += 1;
  const from = LEVEL_STEPS[index]!;
  const next = LEVEL_STEPS[index + 1] ?? null;
  return {
    level: index + 1,
    from,
    next,
    progress: next === null ? 1 : (bananas - from) / (next - from),
  };
}

function badge(id: BadgeId, count: number): Badge {
  const goals: readonly number[] = BADGE_GOALS[id];
  return {
    id,
    count,
    stars: goals.filter((goal) => count >= goal).length,
    maxStars: goals.length,
    next: goals.find((goal) => count < goal) ?? null,
  };
}

/**
 * Rewards for the given logs (ascending by time). Withdrawn answers do not count, and neither
 * does history imported from Anki: it would skip all levels before the first card in the app.
 */
export function rewards(logs: readonly ReviewLog[], ctx: StatsContext): Rewards {
  const { today, from } = windowOf(ctx, 7);
  const { logs: effective, days } = prepareLogs(
    logs.filter((l) => l.deviceId !== ANKI_IMPORT_DEVICE_ID),
    ctx,
  );
  const activeDays = new Set<string>();
  const missed = new Set<Id>();
  const recovered = new Set<Id>();
  const consolidated = new Set<Id>();
  let answers = 0;
  let bananas = 0;
  let bananasToday = 0;
  let run = 0;
  let comebacks = 0;
  let previousDay: string | undefined;
  let knownToday = 0;
  const missesInRow = new Map<Id, number>();
  const lastSeen = new Map<Id, number>();
  const best: Record<RecordId, PersonalBest> = {
    run: { id: 'run', value: 0, day: null },
    memory: { id: 'memory', value: 0, day: null },
    nut: { id: 'nut', value: 0, day: null },
    day: { id: 'day', value: 0, day: null },
  };
  const raise = (id: RecordId, value: number, day: string) => {
    if (value > best[id].value) best[id] = { id, value, day };
  };

  for (let i = 0; i < effective.length; i += 1) {
    const log = effective[i]!;
    const day = days[i]!;
    answers += 1;
    activeDays.add(day);
    if (day !== previousDay) {
      run = 0;
      knownToday = 0;
      if (previousDay !== undefined && day >= shiftDay(previousDay, COMEBACK_DAYS)) comebacks += 1;
      previousDay = day;
    }
    const cardId = log.cardId.toLowerCase();
    const at = Date.parse(log.at);
    // Answers that do not count for FSRS leave `lastReview` alone, but the card was seen.
    const seen = Math.max(
      lastSeen.get(cardId) ?? 0,
      Date.parse(log.fsrsBefore.lastReview ?? '') || 0,
    );
    lastSeen.set(cardId, at);
    if (log.rating > 1) {
      bananas += 1;
      if (day === today) bananasToday += 1;
      run += 1;
      knownToday += 1;
      raise('run', run, day);
      raise('day', knownToday, day);
      raise('nut', missesInRow.get(cardId) ?? 0, day);
      missesInRow.delete(cardId);
      if (seen > 0) raise('memory', Math.floor((at - seen) / DAY_MS), day);
      if (missed.has(cardId)) recovered.add(cardId);
    } else {
      run = 0;
      missed.add(cardId);
      missesInRow.set(cardId, (missesInRow.get(cardId) ?? 0) + 1);
    }
    // Once reached it stays, even if the card is forgotten later.
    const after = log.fsrsAfter;
    if (after.state === 2 && after.stability >= CONSOLIDATED_STABILITY_DAYS)
      consolidated.add(cardId);
  }

  const counts: Record<BadgeId, number> = {
    days: activeDays.size,
    answers,
    run: best.run.value,
    recovered: recovered.size,
    consolidated: consolidated.size,
    comeback: comebacks,
  };
  return {
    bananas,
    bananasToday,
    level: levelOf(bananas),
    badges: BADGE_IDS.map((id) => badge(id, counts[id])),
    records: RECORD_IDS.map((id) => best[id]),
    week: Array.from({ length: 7 }, (_, i) => {
      const day = shiftDay(from, i);
      return { day, active: activeDays.has(day) };
    }),
  };
}

export interface RewardGain {
  bananas: number;
  levelUp: boolean;
  /** Badges with at least one new star. */
  badges: Badge[];
  /** Beaten personal bests; the first value ever is a start and no record. */
  records: PersonalBest[];
}

/** What was added between two states, e.g. by one session. */
export function rewardGain(before: Rewards, after: Rewards): RewardGain {
  const stars = new Map(before.badges.map((b) => [b.id, b.stars]));
  return {
    bananas: Math.max(0, after.bananas - before.bananas),
    levelUp: after.level.level > before.level.level,
    badges: after.badges.filter((b) => b.stars > (stars.get(b.id) ?? 0)),
    records: after.records.filter((r) => {
      const from = RECORD_CHEER_FROM[r.id];
      const old = before.records.find((b) => b.id === r.id)?.value ?? 0;
      return from !== undefined && r.value >= from && old > 0 && r.value > old;
    }),
  };
}
