import { ANKI_IMPORT_DEVICE_ID, type Id, type ReviewLog } from '@kartei/core';
import { shiftDay } from '@kartei/scheduler';
import { CONSOLIDATED_STABILITY_DAYS } from './cards.js';
import { prepareLogs, windowOf, type StatsContext } from './context.js';

/**
 * Rewards (ADR 0024). Everything is derived from the review logs, so nothing has to be stored or
 * synced, and time passing never takes anything away.
 */

/** Bananas needed for each level; the first level starts at 0. */
export const LEVEL_STEPS = [0, 25, 75, 150, 300, 500, 800, 1200, 1800, 2600, 3600, 5000] as const;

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

export interface Rewards {
  /** One per known answer. */
  bananas: number;
  bananasToday: number;
  level: Level;
  badges: Badge[];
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
  let bestRun = 0;
  let comebacks = 0;
  let previousDay: string | undefined;

  for (let i = 0; i < effective.length; i += 1) {
    const log = effective[i]!;
    const day = days[i]!;
    answers += 1;
    activeDays.add(day);
    if (day !== previousDay) {
      run = 0;
      if (previousDay !== undefined && day >= shiftDay(previousDay, COMEBACK_DAYS)) comebacks += 1;
      previousDay = day;
    }
    const cardId = log.cardId.toLowerCase();
    if (log.rating > 1) {
      bananas += 1;
      if (day === today) bananasToday += 1;
      run += 1;
      bestRun = Math.max(bestRun, run);
      if (missed.has(cardId)) recovered.add(cardId);
    } else {
      run = 0;
      missed.add(cardId);
    }
    // Once reached it stays, even if the card is forgotten later.
    const after = log.fsrsAfter;
    if (after.state === 2 && after.stability >= CONSOLIDATED_STABILITY_DAYS)
      consolidated.add(cardId);
  }

  const counts: Record<BadgeId, number> = {
    days: activeDays.size,
    answers,
    run: bestRun,
    recovered: recovered.size,
    consolidated: consolidated.size,
    comeback: comebacks,
  };
  return {
    bananas,
    bananasToday,
    level: levelOf(bananas),
    badges: BADGE_IDS.map((id) => badge(id, counts[id])),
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
}

/** What was added between two states, e.g. by one session. */
export function rewardGain(before: Rewards, after: Rewards): RewardGain {
  const stars = new Map(before.badges.map((b) => [b.id, b.stars]));
  return {
    bananas: Math.max(0, after.bananas - before.bananas),
    levelUp: after.level.level > before.level.level,
    badges: after.badges.filter((b) => b.stars > (stars.get(b.id) ?? 0)),
  };
}
