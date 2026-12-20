import { describe, expect, it } from 'vitest';
import {
  adjustedNewLimit,
  dayBudget,
  DEFAULT_DAY_KINDS,
  estimateSeconds,
  preworkSuggestion,
} from './budget.js';
import { log, plan } from './fixtures/plan.js';

const EST = { newSeconds: 40, reviewSeconds: 20 };
const NOW = '2026-03-10T12:00:00.000Z';

describe('dayBudget (ADR 0019 section 5, rule 1)', () => {
  const kinds = [
    { key: 'shift', minutes: 10 },
    { key: 'free', minutes: null },
  ];

  it('uses the minutes of the day kind, else the default, else no limit', () => {
    const plans = [plan('2026-03-10', 'shift', 99)];
    expect(dayBudget('2026-03-10', plans, kinds, 30)).toBe(10);
    expect(dayBudget('2026-03-11', plans, kinds, 30)).toBe(30);
    expect(dayBudget('2026-03-11', plans, kinds, undefined)).toBeNull();
    expect(dayBudget('2026-03-10', [plan('2026-03-10', 'free', 5)], kinds, 30)).toBeNull();
  });

  it('stays without a limit when the kind is gone and the plan stores null', () => {
    expect(dayBudget('2026-03-10', [plan('2026-03-10', 'deleted', null)], kinds, 30)).toBeNull();
  });

  it('uses neutral default kinds when the user defined none', () => {
    expect(DEFAULT_DAY_KINDS.map((k) => k.key)).toEqual(['normal', 'low', 'free', 'off']);
    expect(dayBudget('2026-03-10', [plan('2026-03-10', 'low', 0)], undefined, 45)).toBe(15);
    expect(dayBudget('2026-03-10', [plan('2026-03-10', 'off', 7)], undefined, 45)).toBe(0);
  });

  it('lets the latest updatedAt win when two records share a date, and ignores deleted ones', () => {
    const older = plan('2026-03-10', 'shift', 0, '2026-01-01T00:00:00.000Z');
    const newer = plan('2026-03-10', 'free', 0, '2026-02-01T00:00:00.000Z');
    expect(dayBudget('2026-03-10', [newer, older], kinds, 30)).toBeNull();
    expect(
      dayBudget(
        '2026-03-10',
        [{ ...newer, deletedAt: '2026-02-02T00:00:00.000Z' }, older],
        kinds,
        30,
      ),
    ).toBe(10);
  });
});

describe('estimateSeconds (ADR 0019 section 5, rule 2)', () => {
  it('falls back to 40 s for new cards and 20 s for reviews without data', () => {
    expect(estimateSeconds([], NOW)).toEqual({ newSeconds: 40, reviewSeconds: 20 });
  });

  it('takes the median per kind, caps an answer at 60 s and ignores logs older than 30 days', () => {
    const logs = [
      log({ at: '2026-03-09T10:00:00.000Z', durationMs: 5_000 }),
      log({ at: '2026-03-09T10:01:00.000Z', durationMs: 9_000 }),
      // a forgotten open card: capped, the median stays small
      log({ at: '2026-03-09T10:02:00.000Z', durationMs: 900_000 }),
      log({ at: '2026-03-09T10:03:00.000Z', state: 0, durationMs: 30_000 }),
      log({ at: '2026-03-09T10:04:00.000Z', state: 0, durationMs: 10_000 }),
      log({ at: '2026-01-01T10:00:00.000Z', durationMs: 1_000 }),
    ];
    expect(estimateSeconds(logs, NOW)).toEqual({ newSeconds: 20, reviewSeconds: 9 });
    const big = [log({ at: '2026-03-09T10:00:00.000Z', durationMs: 900_000 })];
    expect(estimateSeconds(big, NOW).reviewSeconds).toBe(60);
  });

  it('does not count undone answers', () => {
    const logs = [
      log({ id: 1, at: '2026-03-09T10:00:00.000Z', durationMs: 50_000 }),
      log({ at: '2026-03-09T10:00:05.000Z', kind: 'undo', undoes: 1 }),
      log({ at: '2026-03-09T10:01:00.000Z', durationMs: 4_000 }),
    ];
    expect(estimateSeconds(logs, NOW).reviewSeconds).toBe(4);
  });
});

describe('adjustedNewLimit (ADR 0019 section 5, rule 3)', () => {
  const base = { newPerDay: 20, dueReviews: 0, estimate: EST };

  it('gives no new cards at budget 0', () => {
    expect(adjustedNewLimit({ ...base, budgetMinutes: 0 })).toBe(0);
  });

  it('gives 0 new cards when the budget does not even cover the reviews', () => {
    // 10 min = 600 s, 40 due reviews = 800 s
    expect(adjustedNewLimit({ ...base, budgetMinutes: 10, dueReviews: 40 })).toBe(0);
  });

  it('fits new cards into the time left, never above newPerDay', () => {
    // 15 min = 900 s, 30 reviews = 600 s, 300 s / 40 s = 7
    expect(adjustedNewLimit({ ...base, budgetMinutes: 15, dueReviews: 30 })).toBe(7);
    expect(adjustedNewLimit({ ...base, budgetMinutes: 600 })).toBe(20);
  });

  it('keeps newPerDay without a budget', () => {
    expect(adjustedNewLimit({ ...base, budgetMinutes: null, dueReviews: 500 })).toBe(20);
  });
});

describe('preworkSuggestion (ADR 0019 section 5, rule 5)', () => {
  const kinds = [{ key: 'tight', minutes: 5 }];
  const input = (dueDays: string[], plans = [plan('2026-03-12', 'tight', 0)]) => ({
    today: '2026-03-10',
    dueDays,
    dayPlans: plans,
    dayKinds: kinds,
    defaultDailyMinutes: 60,
    estimate: EST,
  });

  it('suggests working ahead when a day in the next 3 has less budget than load', () => {
    // 5 min = 300 s, 20 cards = 400 s on the 12th
    const due = Array.from({ length: 20 }, () => '2026-03-12');
    const s = preworkSuggestion(input(due));
    expect(s).toMatchObject({ forDate: '2026-03-12', maxCards: 20 });
    expect(s!.freeSeconds).toBe(3600);
  });

  it('suggests nothing when the next 3 days are fine', () => {
    const due = Array.from({ length: 10 }, () => '2026-03-12');
    expect(preworkSuggestion(input(due))).toBeNull();
    // the tight day is beyond the 3-day horizon
    const far = Array.from({ length: 20 }, () => '2026-03-14');
    expect(preworkSuggestion(input(far, [plan('2026-03-14', 'tight', 0)]))).toBeNull();
  });

  it('suggests nothing when today has no free budget left', () => {
    const due = [
      ...Array.from({ length: 20 }, () => '2026-03-12'),
      ...Array.from({ length: 200 }, () => '2026-03-09'),
    ];
    expect(preworkSuggestion(input(due))).toBeNull();
  });
});
