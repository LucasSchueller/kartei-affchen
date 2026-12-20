import { describe, expect, it } from 'vitest';
import { heatmap, repsPerDay } from './activity.js';
import { forecast, progress, weakestCards, weakestFields } from './cards.js';
import { card, CTX, log, uuid } from './fixtures.js';
import { retention } from './retention.js';

describe('study days (ADR 0019 section 8, ADR 0014)', () => {
  it('counts a review at 03:59 local to the previous study day and 04:00 to the new one', () => {
    // 2026-03-10 03:59 Berlin = 02:59Z, 04:00 Berlin = 03:00Z (CET, UTC+1)
    const logs = [log({ at: '2026-03-10T02:59:00.000Z' }), log({ at: '2026-03-10T03:00:00.000Z' })];
    const h = Object.fromEntries(heatmap(logs, CTX).map((d) => [d.day, d.count]));
    expect(h['2026-03-09']).toBe(1);
    expect(h['2026-03-10']).toBe(1);
  });

  it('follows the time zone across the DST change', () => {
    // 2026-03-29 02:00 -> 03:00 in Berlin; 03:30 CEST = 01:30Z is still study day 03-28
    const ctx = { ...CTX, now: '2026-03-29T10:00:00.000Z' };
    const h = Object.fromEntries(
      heatmap(
        [log({ at: '2026-03-29T01:30:00.000Z' }), log({ at: '2026-03-29T02:00:00.000Z' })],
        ctx,
      ).map((d) => [d.day, d.count]),
    );
    expect(h['2026-03-28']).toBe(1);
    expect(h['2026-03-29']).toBe(1);
  });
});

describe('heatmap (ADR 0019 section 8)', () => {
  it('covers 365 days, counts all modes and skips undone answers and undo records', () => {
    const logs = [
      log({ at: '2026-03-09T10:00:00.000Z' }),
      log({ at: '2026-03-09T10:01:00.000Z', mode: 'offSchedule', counted: false }),
      log({ id: 7, at: '2026-03-09T10:02:00.000Z' }),
      log({ at: '2026-03-09T10:03:00.000Z', kind: 'undo', undoes: 7 }),
      log({ at: '2025-03-10T10:00:00.000Z' }), // 365 days back: outside the window
    ];
    const h = heatmap(logs, CTX);
    expect(h).toHaveLength(365);
    expect(h[364]).toEqual({ day: '2026-03-10', count: 0 });
    expect(h[363]).toEqual({ day: '2026-03-09', count: 2 });
    expect(h[0]!.day).toBe('2025-03-11');
    expect(h.reduce((s, d) => s + d.count, 0)).toBe(2);
  });
});

describe('repsPerDay (ADR 0019 section 8)', () => {
  it('splits new, review and retry rounds over the last 30 days', () => {
    const logs = [
      log({ at: '2026-03-10T08:00:00.000Z', state: 0 }),
      log({ at: '2026-03-10T08:01:00.000Z', state: 2 }),
      log({ at: '2026-03-10T08:02:00.000Z', state: 2, mode: 'retryRound', counted: false }),
      log({ at: '2026-02-01T08:00:00.000Z' }),
    ];
    const r = repsPerDay(logs, CTX);
    expect(r).toHaveLength(30);
    expect(r[29]).toEqual({ day: '2026-03-10', new: 1, review: 1, retry: 1 });
    expect(r.reduce((s, d) => s + d.new + d.review + d.retry, 0)).toBe(3);
  });
});

describe('retention (ADR 0019 section 8)', () => {
  const day = (n: number) => `2026-03-0${n}T10:00:00.000Z`;

  it('says too little data below 20 answers', () => {
    const logs = Array.from({ length: 19 }, () => log({ at: day(5) }));
    expect(retention(logs, CTX).overall).toMatchObject({
      rate: null,
      enoughData: false,
      answers: 19,
    });
  });

  it('counts only review-state answers that count for FSRS, never learning steps or undone ones', () => {
    const logs = [
      ...Array.from({ length: 16 }, () => log({ at: day(5), rating: 3 })),
      ...Array.from({ length: 4 }, () => log({ at: day(5), rating: 1 })),
      // none of these may count
      ...Array.from({ length: 10 }, () => log({ at: day(5), rating: 1, state: 1 })),
      ...Array.from({ length: 10 }, () => log({ at: day(5), rating: 1, state: 0 })),
      ...Array.from({ length: 10 }, () => log({ at: day(5), rating: 1, counted: false })),
      log({ id: 9, at: day(5), rating: 1 }),
      log({ at: day(5), kind: 'undo', undoes: 9 }),
      log({ at: '2026-01-05T10:00:00.000Z', rating: 1 }), // older than 30 days
    ];
    const r = retention(logs, CTX).overall;
    expect(r).toMatchObject({ answers: 20, remembered: 16, enoughData: true });
    expect(r.rate).toBeCloseTo(0.8);
  });

  it('reports per deck when asked', () => {
    const logs = Array.from({ length: 20 }, (_, i) => log({ at: day(5), cardId: 1 + (i % 2) }));
    const deckOf = (id: string) => (id === uuid(1) ? uuid(0xa) : uuid(0xb));
    const r = retention(logs, CTX, deckOf);
    expect(r.byDeck.get(uuid(0xa))).toMatchObject({ answers: 10, enoughData: false, rate: null });
  });
});

describe('forecast (ADR 0019 section 8)', () => {
  it('puts overdue cards on today, skips suspended and new cards, covers 30 days', () => {
    const due = (iso: string, extra = {}) =>
      card({ id: 1, schedule: { state: 2, due: iso, status: 'review' }, ...extra });
    const f = forecast(
      [
        due('2026-03-01T10:00:00.000Z'),
        due('2026-03-10T10:00:00.000Z'),
        due('2026-03-12T10:00:00.000Z'),
        due('2026-03-12T10:00:00.000Z', { suspended: true }),
        due('2026-04-20T10:00:00.000Z'),
        card({ id: 2 }),
      ],
      CTX,
    );
    expect(f).toHaveLength(30);
    expect(f[0]).toEqual({ day: '2026-03-10', due: 2 });
    expect(f[2]).toEqual({ day: '2026-03-12', due: 1 });
    expect(f.reduce((s, d) => s + d.due, 0)).toBe(3);
  });
});

describe('progress (ADR 0019 section 8)', () => {
  it('buckets cards into new, working and consolidated, core and depth apart', () => {
    const p = progress([
      card({ id: 1 }),
      card({ id: 2, schedule: { state: 1, stability: 100 } }),
      card({ id: 3, schedule: { state: 2, stability: 20.9 } }),
      card({ id: 4, schedule: { state: 2, stability: 21 } }),
      card({ id: 5, tier: 'vertiefung', schedule: { state: 2, stability: 50 } }),
      card({ id: 6, suspended: true }),
    ]).get(uuid(0xdec))!;
    expect(p.kern).toEqual({ new: 1, working: 2, consolidated: 1 });
    expect(p.vertiefung).toEqual({ new: 0, working: 0, consolidated: 1 });
  });
});

describe('weakestCards and weakestFields (ADR 0019 section 8)', () => {
  const answers = (cardId: number, ratings: (1 | 3)[]) =>
    ratings.map((rating) => log({ cardId, rating, at: '2026-03-05T10:00:00.000Z' }));

  it('needs 4 answers in 90 days, ranks by failure rate then lapses and caps at 20', () => {
    const cards = [
      card({ id: 1, schedule: { lapses: 1 } }),
      card({ id: 2, schedule: { lapses: 5 } }),
      card({ id: 3 }),
      card({ id: 4 }),
    ];
    const logs = [
      ...answers(1, [1, 1, 3, 3]),
      ...answers(2, [1, 1, 3, 3]),
      ...answers(3, [1, 1, 1]), // only 3 answers
      ...answers(4, [1, 3, 3, 3]),
      log({ cardId: 4, rating: 1, at: '2025-11-01T10:00:00.000Z' }), // older than 90 days
      log({ cardId: 99, rating: 1, at: '2026-03-05T10:00:00.000Z' }),
    ];
    const w = weakestCards(logs, cards, CTX);
    expect(w.map((x) => x.cardId)).toEqual([uuid(2), uuid(1), uuid(4)]);
    expect(w[0]).toMatchObject({ answers: 4, failed: 2, failRate: 0.5, lapses: 5 });

    const many = Array.from({ length: 30 }, (_, i) => card({ id: 100 + i }));
    const manyLogs = many.flatMap((_, i) => answers(100 + i, [1, 3, 3, 3]));
    expect(weakestCards(manyLogs, many, CTX)).toHaveLength(20);
  });

  it('ranks sub-item fields by fail count', () => {
    const cards = [
      card({ id: 1, subItems: { a: { failCount: 2 }, b: { failCount: 0 } } }),
      card({ id: 2, subItems: { c: { failCount: 5, lastFailed: '2026-03-01T10:00:00.000Z' } } }),
    ];
    expect(weakestFields(cards).map((f) => [f.key, f.failCount])).toEqual([
      ['c', 5],
      ['a', 2],
    ]);
  });
});
