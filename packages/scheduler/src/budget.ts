import type { DayPlan, IsoDateTime, ReviewLog } from '@kartei/core';
import { shiftDay } from './day.js';
import { effectiveLogs } from './undo.js';

/**
 * Day budget and estimates (ADR 0019 section 5). The budget never moves due dates, it only
 * limits the selection: new cards per day, a gentle end, and prework suggestions.
 */

/** Kind of day in the duty plan; `minutes: null` means no limit. Mirrors `UserSettings.dayKinds`. */
export interface DayKindInput {
  key: string;
  minutes: number | null;
}

/** Neutral defaults used when the user has not defined kinds (ADR 0019 section 5). */
export const DEFAULT_DAY_KINDS: readonly DayKindInput[] = [
  { key: 'normal', minutes: null },
  { key: 'low', minutes: 15 },
  { key: 'free', minutes: null },
  { key: 'off', minutes: 0 },
];

/** Seconds per answer, new cards and reviews apart. */
export interface TimeEstimate {
  newSeconds: number;
  reviewSeconds: number;
}

export const DEFAULT_NEW_SECONDS = 40;
export const DEFAULT_REVIEW_SECONDS = 20;
/** One answer counts at most this long, so a forgotten open card cannot skew the median. */
export const MAX_ANSWER_SECONDS = 60;
const ESTIMATE_DAYS = 30;

/**
 * Budget in minutes for a study day: minutes of the day kind in the duty plan, else
 * `defaultDailyMinutes`, else `null` (no limit). With several records for one date the one
 * with the latest `updatedAt` wins; soft-deleted records are ignored. A plan whose kind is
 * unknown falls back to the minutes stored in the plan itself.
 */
export function dayBudget(
  date: string,
  dayPlans: readonly Pick<DayPlan, 'date' | 'kind' | 'minutes' | 'updatedAt' | 'deletedAt'>[],
  dayKinds: readonly DayKindInput[] | undefined,
  defaultDailyMinutes: number | null | undefined,
): number | null {
  let plan: (typeof dayPlans)[number] | undefined;
  for (const p of dayPlans) {
    if (p.date !== date || p.deletedAt) continue;
    if (!plan || Date.parse(p.updatedAt) > Date.parse(plan.updatedAt)) plan = p;
  }
  if (plan) {
    const kind = (dayKinds ?? DEFAULT_DAY_KINDS).find((k) => k.key === plan.kind);
    return kind ? kind.minutes : plan.minutes;
  }
  return defaultDailyMinutes ?? null;
}

function median(xs: number[]): number {
  xs.sort((a, b) => a - b);
  const mid = xs.length >> 1;
  return xs.length % 2 === 1 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2;
}

/**
 * Seconds per answer: median `durationMs` of the effective logs of the last 30 days
 * (undone logs do not count), separately for new cards (state before 0) and reviews,
 * each answer capped at 60 s. Without data 40 s (new) and 20 s (review).
 */
export function estimateSeconds(logs: readonly ReviewLog[], now: IsoDateTime): TimeEstimate {
  const to = Date.parse(now);
  const from = to - ESTIMATE_DAYS * 86_400_000;
  const fresh: number[] = [];
  const old: number[] = [];
  for (const l of effectiveLogs(logs)) {
    const t = Date.parse(l.at);
    if (t < from || t > to) continue;
    const s = Math.min(l.durationMs / 1000, MAX_ANSWER_SECONDS);
    (l.fsrsBefore.state === 0 ? fresh : old).push(s);
  }
  return {
    newSeconds: fresh.length > 0 ? median(fresh) : DEFAULT_NEW_SECONDS,
    reviewSeconds: old.length > 0 ? median(old) : DEFAULT_REVIEW_SECONDS,
  };
}

/**
 * New cards allowed today: `min(newPerDay, floor((budget - time of due reviews) / time per new card))`,
 * never below 0. Budget 0 means none; `null` budget means no limit.
 */
export function adjustedNewLimit(i: {
  newPerDay: number;
  budgetMinutes: number | null;
  dueReviews: number;
  estimate: TimeEstimate;
}): number {
  if (i.budgetMinutes === null) return i.newPerDay;
  if (i.budgetMinutes <= 0) return 0;
  const free = i.budgetMinutes * 60 - i.dueReviews * i.estimate.reviewSeconds;
  const fit = Math.floor(free / i.estimate.newSeconds);
  return Math.max(0, Math.min(i.newPerDay, fit));
}

/** Suggestion to study ahead for a day whose budget is too small for its load. */
export interface PreworkSuggestion {
  /** Study day (YYYY-MM-DD) the work is for; the session takes cards due on that day. */
  forDate: string;
  /** Free seconds of today after today's own load; `null` when today has no limit. */
  freeSeconds: number | null;
  /** Cards that fit into today's free time. */
  maxCards: number;
}

/**
 * Prework (ADR 0019 section 5): if one of the next 3 days has a budget smaller than the
 * estimated load of its due cards, and today has free budget left, suggest working ahead for
 * the first such day. `dueDays` holds the study day of the due date of every card that takes
 * part (not suspended, not new); overdue cards count to today. `null` when nothing is needed.
 */
export function preworkSuggestion(i: {
  today: string;
  dueDays: readonly string[];
  dayPlans: readonly Pick<DayPlan, 'date' | 'kind' | 'minutes' | 'updatedAt' | 'deletedAt'>[];
  dayKinds: readonly DayKindInput[] | undefined;
  defaultDailyMinutes: number | null | undefined;
  estimate: TimeEstimate;
  /** Seconds already learned today; they use up today's budget. */
  learnedSecondsToday?: number;
}): PreworkSuggestion | null {
  const perDay = new Map<string, number>();
  let overdue = 0;
  for (const d of i.dueDays) {
    if (d <= i.today) overdue += 1;
    else perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  const todayBudget = dayBudget(i.today, i.dayPlans, i.dayKinds, i.defaultDailyMinutes);
  const todayLoad = overdue * i.estimate.reviewSeconds + (i.learnedSecondsToday ?? 0);
  const free = todayBudget === null ? Infinity : todayBudget * 60 - todayLoad;
  if (free <= 0) return null;
  for (let n = 1; n <= 3; n += 1) {
    const date = shiftDay(i.today, n);
    const budget = dayBudget(date, i.dayPlans, i.dayKinds, i.defaultDailyMinutes);
    if (budget === null) continue;
    const load = (perDay.get(date) ?? 0) * i.estimate.reviewSeconds;
    if (budget * 60 < load) {
      const cards = Number.isFinite(free) ? Math.floor(free / i.estimate.reviewSeconds) : Infinity;
      const due = perDay.get(date) ?? 0;
      return {
        forDate: date,
        freeSeconds: Number.isFinite(free) ? free : null,
        maxCards: Math.min(cards, due),
      };
    }
  }
  return null;
}
