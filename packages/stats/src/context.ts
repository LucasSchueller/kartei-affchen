import type { Card, Id, IsoDateTime, ReviewLog, Tier } from '@kartei/core';
import { effectiveLogs, shiftDay, studyDay, type DayOptions } from '@kartei/scheduler';

/** Reference instant and study-day frame; every statistic counts in study days (ADR 0014). */
export interface StatsContext extends DayOptions {
  now: IsoDateTime;
}

/** Card as the statistics see it: the stored card plus where its note lives. */
export type StatCard = Pick<Card, 'id' | 'schedule' | 'suspended' | 'subItems'> & {
  deckId: Id;
  tier: Tier;
};

const BUCKET_MS = 15 * 60_000;

/**
 * Study-day lookup with a cache per 15-minute bucket. UTC offsets and `dayStartHour` change the
 * study day only at quarter-hour boundaries, so this is exact for real time zones and avoids
 * one `Intl` call per log (100,000 logs must stay well below 500 ms).
 */
export function dayMapper(o: DayOptions): (at: IsoDateTime) => string {
  const cache = new Map<number, string>();
  return (at) => {
    const bucket = Math.floor(Date.parse(at) / BUCKET_MS);
    let d = cache.get(bucket);
    if (d === undefined) {
      d = studyDay(new Date(bucket * BUCKET_MS).toISOString(), o);
      cache.set(bucket, d);
    }
    return d;
  };
}

/** Today's study day and the first day of a window of `days` days ending today. */
export function windowOf(ctx: StatsContext, days: number): { today: string; from: string } {
  const today = studyDay(ctx.now, ctx);
  return { today, from: shiftDay(today, -(days - 1)) };
}

/** Effective logs (not undone, kind review) with the study day of each. */
export interface PreparedLogs {
  logs: ReviewLog[];
  days: string[];
}

const prepared = new WeakMap<readonly ReviewLog[], Map<string, PreparedLogs>>();

/**
 * Effective logs and their study days, cached per input array (by identity) and day frame so
 * that several statistics over the same logs do the work once. Callers must not mutate the array.
 */
export function prepareLogs(logs: readonly ReviewLog[], o: DayOptions): PreparedLogs {
  const key = `${o.timezone}|${o.dayStartHour}`;
  let perFrame = prepared.get(logs);
  if (!perFrame) {
    perFrame = new Map();
    prepared.set(logs, perFrame);
  }
  let p = perFrame.get(key);
  if (!p) {
    const effective = effectiveLogs(logs);
    const dayOf = dayMapper(o);
    p = { logs: effective, days: effective.map((l) => dayOf(l.at)) };
    perFrame.set(key, p);
  }
  return p;
}
