import type { ReviewLog } from '@kartei/core';
import { shiftDay } from '@kartei/scheduler';
import { prepareLogs, windowOf, type StatsContext } from './context.js';

/** Reviews of one study day. */
export interface DayActivity {
  day: string;
  count: number;
}

export const HEATMAP_DAYS = 365;
export const PER_DAY_DAYS = 30;

function dayList(from: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => shiftDay(from, i));
}

/**
 * Heatmap (ADR 0019 section 8): reviews per study day of the last 365 days, oldest first, a
 * zero for days without any. All modes count; withdrawn (undone) answers and undo records do not.
 */
export function heatmap(logs: readonly ReviewLog[], ctx: StatsContext): DayActivity[] {
  const { from, today } = windowOf(ctx, HEATMAP_DAYS);
  const { days } = prepareLogs(logs, ctx);
  const counts = new Map<string, number>();
  for (const d of days) {
    if (d < from || d > today) continue;
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return dayList(from, HEATMAP_DAYS).map((day) => ({ day, count: counts.get(day) ?? 0 }));
}

/** Reviews of one study day, split into new cards, reviews and retry rounds. */
export interface DayBreakdown {
  day: string;
  new: number;
  review: number;
  retry: number;
}

/**
 * Reviews per day of the last 30 study days, oldest first. Retry-round answers count as `retry`
 * whatever the card state; otherwise the state before the answer decides new (0) or review.
 */
export function repsPerDay(logs: readonly ReviewLog[], ctx: StatsContext): DayBreakdown[] {
  const { from, today } = windowOf(ctx, PER_DAY_DAYS);
  const { logs: eff, days } = prepareLogs(logs, ctx);
  const out = new Map<string, DayBreakdown>(
    dayList(from, PER_DAY_DAYS).map((day) => [day, { day, new: 0, review: 0, retry: 0 }]),
  );
  for (let i = 0; i < eff.length; i += 1) {
    const d = days[i]!;
    const l = eff[i]!;
    if (d < from || d > today) continue;
    const row = out.get(d)!;
    if (l.mode === 'retryRound') row.retry += 1;
    else if (l.fsrsBefore.state === 0) row.new += 1;
    else row.review += 1;
  }
  return [...out.values()];
}
