import type { Id, IsoDateTime, ReviewLog, Tier } from '@kartei/core';
import { shiftDay } from '@kartei/scheduler';
import { dayMapper, prepareLogs, windowOf, type StatCard, type StatsContext } from './context.js';

export const FORECAST_DAYS = 30;
/** Stability in days from which a card counts as consolidated. */
export const CONSOLIDATED_STABILITY_DAYS = 21;
export const WEAKEST_WINDOW_DAYS = 90;
export const WEAKEST_MIN_ANSWERS = 4;
export const WEAKEST_LIMIT = 20;

/**
 * Forecast (ADR 0019 section 8): cards due per study day, today and the next 29 days. Overdue
 * cards count to today; suspended and new cards are left out.
 */
export function forecast(
  cards: readonly Pick<StatCard, 'schedule' | 'suspended'>[],
  ctx: StatsContext,
): { day: string; due: number }[] {
  const { today } = windowOf(ctx, 1);
  const last = shiftDay(today, FORECAST_DAYS - 1);
  const dayOf = dayMapper(ctx);
  const counts = new Map<string, number>();
  for (const c of cards) {
    if (c.suspended || c.schedule.state === 0) continue;
    let d = dayOf(c.schedule.due);
    if (d > last) continue;
    if (d < today) d = today;
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return Array.from({ length: FORECAST_DAYS }, (_, i) => {
    const day = shiftDay(today, i);
    return { day, due: counts.get(day) ?? 0 };
  });
}

export interface ProgressBuckets {
  new: number;
  working: number;
  consolidated: number;
}

/** Progress of one deck, core and depth cards apart. */
export type DeckProgress = Record<Tier, ProgressBuckets>;

const emptyBuckets = (): ProgressBuckets => ({ new: 0, working: 0, consolidated: 0 });

/**
 * Progress per deck (ADR 0019 section 8): new (state 0), working (learning phase or stability
 * below 21 days) and consolidated (review state, stability from 21 days), separately for core
 * and depth cards. Only the deck a note lies in counts (no sub-deck roll-up); suspended cards
 * are left out.
 */
export function progress(cards: readonly StatCard[]): Map<Id, DeckProgress> {
  const out = new Map<Id, DeckProgress>();
  for (const c of cards) {
    if (c.suspended) continue;
    let p = out.get(c.deckId);
    if (!p) {
      p = { kern: emptyBuckets(), vertiefung: emptyBuckets() };
      out.set(c.deckId, p);
    }
    const s = c.schedule;
    const bucket =
      s.state === 0
        ? 'new'
        : s.state === 2 && s.stability >= CONSOLIDATED_STABILITY_DAYS
          ? 'consolidated'
          : 'working';
    p[c.tier][bucket] += 1;
  }
  return out;
}

export interface WeakCard {
  cardId: Id;
  answers: number;
  failed: number;
  failRate: number;
  lapses: number;
}

/**
 * Weakest cards (ADR 0019 section 8): failure rate (rating 1) of the last 90 study days among
 * cards with at least 4 answers, then by lapses, at most 20. Undone answers do not count;
 * logs of cards that are not in `cards` (deleted) are skipped.
 */
export function weakestCards(
  logs: readonly ReviewLog[],
  cards: readonly Pick<StatCard, 'id' | 'schedule'>[],
  ctx: StatsContext,
): WeakCard[] {
  const { from, today } = windowOf(ctx, WEAKEST_WINDOW_DAYS);
  const { logs: eff, days } = prepareLogs(logs, ctx);
  const lapses = new Map(cards.map((c) => [c.id.toLowerCase(), c.schedule.lapses]));
  const acc = new Map<string, { id: Id; a: number; f: number }>();
  for (let i = 0; i < eff.length; i += 1) {
    const l = eff[i]!;
    const d = days[i]!;
    if (d < from || d > today) continue;
    const key = l.cardId.toLowerCase();
    if (!lapses.has(key)) continue;
    const e = acc.get(key) ?? { id: l.cardId, a: 0, f: 0 };
    e.a += 1;
    if (l.rating === 1) e.f += 1;
    acc.set(key, e);
  }
  return [...acc.entries()]
    .filter(([, e]) => e.a >= WEAKEST_MIN_ANSWERS)
    .map(([key, e]) => ({
      cardId: e.id,
      answers: e.a,
      failed: e.f,
      failRate: e.f / e.a,
      lapses: lapses.get(key)!,
    }))
    .sort(
      (a, b) =>
        b.failRate - a.failRate ||
        b.lapses - a.lapses ||
        (a.cardId.toLowerCase() < b.cardId.toLowerCase() ? -1 : 1),
    )
    .slice(0, WEAKEST_LIMIT);
}

export interface WeakField {
  cardId: Id;
  /** Key of the sub-item (e.g. an occlusion shape). */
  key: string;
  failCount: number;
  lastFailed?: IsoDateTime;
}

/** Weakest fields (ADR 0019 section 8): sub-items of cards by `failCount`, at most 20. */
export function weakestFields(cards: readonly Pick<StatCard, 'id' | 'subItems'>[]): WeakField[] {
  const out: WeakField[] = [];
  for (const c of cards) {
    for (const [key, item] of Object.entries(c.subItems ?? {})) {
      if (item.failCount > 0) {
        out.push({
          cardId: c.id,
          key,
          failCount: item.failCount,
          ...(item.lastFailed !== undefined ? { lastFailed: item.lastFailed } : {}),
        });
      }
    }
  }
  return out
    .sort(
      (a, b) =>
        b.failCount - a.failCount ||
        (a.cardId.toLowerCase() + a.key < b.cardId.toLowerCase() + b.key ? -1 : 1),
    )
    .slice(0, WEAKEST_LIMIT);
}
