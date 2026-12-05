import { DEFAULT_SETTINGS, SchedulerSnapshotSchema, type ReviewLog } from '@kartei/core';
import { describe, expect, it, vi } from 'vitest';
import { studyDay } from './day.js';
import {
  applyReview,
  initialSchedule,
  previewReview,
  recomputeSchedule,
  snapshotFromSettings,
} from './fsrs.js';
import { simulate } from './fixtures/history.js';

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CARD = uuid(0xc0de);
const BERLIN = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const utcSnap = snapshotFromSettings(DEFAULT_SETTINGS);
const daySnap = snapshotFromSettings(DEFAULT_SETTINGS, null, BERLIN);

/** First review (new card) then a second one; returns the state after the second. */
async function twoReviews(first: string, second: string, snapshot = daySnap) {
  const a = await applyReview({
    cardId: CARD,
    before: initialSchedule(),
    grade: 3,
    at: first,
    snapshot,
  });
  return applyReview({ cardId: CARD, before: a, grade: 3, at: second, snapshot });
}

const MIN = 60_000;
const plusDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wallTime = (at: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(at));
const iso = (ms: number): string => new Date(ms).toISOString();

/** Reference with plain UTC days: both instants on the same UTC day. */
const sameDayRef = (gapMs: number) =>
  twoReviews(
    '2026-01-10T10:00:00.000Z',
    iso(Date.parse('2026-01-10T10:00:00.000Z') + gapMs),
    utcSnap,
  );
/** Reference with plain UTC days: the instants straddle UTC midnight. */
const nextDayRef = (gapMs: number) =>
  twoReviews(
    iso(Date.parse('2026-01-11T00:00:00.000Z') - gapMs / 2),
    iso(Date.parse('2026-01-11T00:00:00.000Z') + gapMs / 2),
    utcSnap,
  );

const key = (s: Awaited<ReturnType<typeof twoReviews>>) => [
  s.stability,
  s.difficulty,
  s.scheduledDays,
];

describe('study day as day frame of ts-fsrs (ADR 0014)', () => {
  const sameDay: [string, string, string, string][] = [
    ['winter 23:30 and 00:30', '2026-01-14T22:30:00.000Z', '2026-01-14T23:30:00.000Z', '1h'],
    ['summer 23:30 and 00:30', '2026-07-14T21:30:00.000Z', '2026-07-14T22:30:00.000Z', '1h'],
    // night of the spring-forward change, 28 -> 29 March 2026
    ['spring-forward night', '2026-03-28T22:30:00.000Z', '2026-03-28T23:30:00.000Z', '1h'],
    // night of the fall-back change, 24 -> 25 October 2026
    ['fall-back night', '2026-10-24T21:30:00.000Z', '2026-10-24T23:30:00.000Z', '2h'],
  ];

  it.each(sameDay)('%s count as the same study day', async (_n, a, b) => {
    expect(studyDay(a, BERLIN)).toBe(studyDay(b, BERLIN));
    const gap = Date.parse(b) - Date.parse(a);
    expect(key(await twoReviews(a, b))).toEqual(key(await sameDayRef(gap)));
  });

  it('00:30 and 01:30 local time are the same study day for FSRS, unlike with adapter 1', async () => {
    const a = '2026-01-14T23:30:00.000Z'; // 00:30 CET, UTC day changes at 01:00 local
    const b = '2026-01-15T00:30:00.000Z'; // 01:30 CET
    expect(key(await twoReviews(a, b))).toEqual(key(await sameDayRef(60 * MIN)));
    expect(key(await twoReviews(a, b, utcSnap))).toEqual(key(await nextDayRef(60 * MIN)));
    expect(key(await twoReviews(a, b))).not.toEqual(key(await twoReviews(a, b, utcSnap)));
  });

  const differentDay: [string, string, string][] = [
    ['winter 03:59 and 04:01', '2026-01-15T02:59:00.000Z', '2026-01-15T03:01:00.000Z'],
    ['summer 03:59 and 04:01', '2026-07-15T01:59:00.000Z', '2026-07-15T02:01:00.000Z'],
    ['change day 03:59 and 04:01', '2026-03-29T01:59:00.000Z', '2026-03-29T02:01:00.000Z'],
  ];

  it.each(differentDay)('%s are different study days', async (_n, a, b) => {
    expect(studyDay(a, BERLIN)).not.toBe(studyDay(b, BERLIN));
    const gap = Date.parse(b) - Date.parse(a);
    expect(key(await twoReviews(a, b))).toEqual(key(await nextDayRef(gap)));
  });

  it('night shift: evening, night and early morning are one day, the next evening is the next', async () => {
    // 22:00, 01:00, 03:30 (Jan 14/15, CET) and 22:00 on Jan 15
    const times = [
      '2026-01-14T21:00:00.000Z',
      '2026-01-15T00:00:00.000Z',
      '2026-01-15T02:30:00.000Z',
      '2026-01-15T21:00:00.000Z',
    ];
    expect(new Set(times.slice(0, 3).map((t) => studyDay(t, BERLIN))).size).toBe(1);
    expect(studyDay(times[3]!, BERLIN)).not.toBe(studyDay(times[0]!, BERLIN));
    let s = initialSchedule();
    const seen: number[] = [];
    for (const at of times) {
      s = await applyReview({ cardId: CARD, before: s, grade: 3, at, snapshot: daySnap });
      seen.push(s.reps);
    }
    expect(seen).toEqual([1, 2, 3, 4]);
    // the third review (03:30) used the short-term formula like a UTC same-day pair would
    const third = await applyReview({
      cardId: CARD,
      before: await twoReviews(times[0]!, times[1]!),
      grade: 3,
      at: times[2]!,
      snapshot: daySnap,
    });
    const ref = await applyReview({
      cardId: CARD,
      before: await twoReviews('2026-01-10T10:00:00.000Z', '2026-01-10T13:00:00.000Z', utcSnap),
      grade: 3,
      at: '2026-01-10T15:30:00.000Z',
      snapshot: utcSnap,
    });
    expect([third.stability, third.difficulty]).toEqual([ref.stability, ref.difficulty]);
  });

  it('keeps real distances: learning step due is exactly 1 minute after the answer', async () => {
    const at = '2026-01-14T23:30:00.000Z';
    const out = await applyReview({
      cardId: CARD,
      before: initialSchedule(),
      grade: 1,
      at,
      snapshot: daySnap,
    });
    expect(out.lastReview).toBe(at);
    expect(Date.parse(out.due) - Date.parse(at)).toBe(MIN);
    const prev = await previewReview({
      cardId: CARD,
      before: initialSchedule(),
      at,
      snapshot: daySnap,
    });
    expect(prev[1]).toEqual(out);
  });

  it('day-based intervals keep the study-day clock time across DST', async () => {
    const answer = (at: string, stability: number) =>
      applyReview({
        cardId: CARD,
        before: {
          ...initialSchedule(),
          state: 2,
          status: 'review',
          stability,
          difficulty: 5,
          reps: 3,
          scheduledDays: 1,
          lastReview: '2026-01-01T10:00:00.000Z',
          due: '2026-01-02T10:00:00.000Z',
        },
        grade: 3,
        at,
        snapshot: { ...daySnap, enableFuzz: false },
      });
    // winter, no change: exactly N days of real time
    const plain = await answer('2026-01-10T10:00:00.000Z', 5);
    expect(Date.parse(plain.due) - Date.parse('2026-01-10T10:00:00.000Z')).toBe(
      plain.scheduledDays * 86_400_000,
    );
    // answer 28 Mar 03:30 CET (study day 27 Mar), spring forward before the due date
    const springAt = '2026-03-28T02:30:00.000Z';
    const spring = await answer(springAt, 28);
    expect(spring.scheduledDays).toBeGreaterThan(7);
    expect(studyDay(spring.due, BERLIN)).toBe(plusDays('2026-03-27', spring.scheduledDays));
    expect(wallTime(spring.due)).toBe('03:30');
    // answer 24 Oct 04:30 CEST (study day 24 Oct), fall back before the due date
    const fallAt = '2026-10-24T02:30:00.000Z';
    const fall = await answer(fallAt, 48);
    expect(fall.scheduledDays).toBeGreaterThan(7);
    expect(studyDay(fall.due, BERLIN)).toBe(plusDays('2026-10-24', fall.scheduledDays));
    expect(wallTime(fall.due)).toBe('04:30');
  });

  it('recomputing from logs gives identical cards, in any order', async () => {
    const at = [
      '2026-01-14T21:00:00.000Z',
      '2026-01-14T23:30:00.000Z',
      '2026-01-15T00:30:00.000Z',
      '2026-01-15T02:59:00.000Z',
      '2026-01-15T03:01:00.000Z',
      '2026-01-20T07:00:00.000Z',
    ];
    const { logs, schedule } = await simulate(
      CARD,
      at.map((t, i) => ({ id: uuid(i + 1), at: t, grade: i === 3 ? 1 : 3, snapshot: daySnap })),
    );
    expect(await recomputeSchedule(CARD, logs)).toEqual(schedule);
    expect(await recomputeSchedule(CARD, [...logs].reverse())).toEqual(schedule);
    const roundTrip = JSON.parse(JSON.stringify(logs)) as ReviewLog[];
    expect(await recomputeSchedule(CARD, roundTrip)).toEqual(schedule);
  });

  it('each log keeps the frame it was learned with', async () => {
    const tokyo = snapshotFromSettings(DEFAULT_SETTINGS, null, {
      timezone: 'Asia/Tokyo',
      dayStartHour: 4,
    });
    const steps = [
      { id: uuid(1), at: '2026-01-14T21:00:00.000Z', grade: 3 as const, snapshot: daySnap },
      { id: uuid(2), at: '2026-01-15T00:30:00.000Z', grade: 3 as const, snapshot: tokyo },
    ];
    const { logs, schedule } = await simulate(CARD, steps);
    expect(await recomputeSchedule(CARD, logs)).toEqual(schedule);
  });
});

describe('snapshot adapter 2', () => {
  it('carries zone and day start, and passes the schema', () => {
    expect(daySnap).toMatchObject({ adapter: 2, timezone: 'Europe/Berlin', dayStartHour: 4 });
    expect(SchedulerSnapshotSchema.safeParse(daySnap).success).toBe(true);
    expect(utcSnap.adapter).toBe(1);
  });

  it('rejects an invalid IANA zone in the schema', () => {
    const bad = { ...daySnap, timezone: 'Mars/Olympus' };
    expect(SchedulerSnapshotSchema.safeParse(bad).success).toBe(false);
  });

  it('falls back to UTC days with a warning for an unknown zone', async () => {
    const bad = { ...daySnap, timezone: 'Mars/Olympus' };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = '2026-01-14T23:30:00.000Z';
    const b = '2026-01-15T00:30:00.000Z';
    expect(key(await twoReviews(a, b, bad))).toEqual(key(await twoReviews(a, b, utcSnap)));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('rejects an adapter 2 snapshot without a day frame', async () => {
    await expect(
      applyReview({
        cardId: CARD,
        before: initialSchedule(),
        grade: 3,
        at: '2026-01-14T21:00:00.000Z',
        snapshot: { ...utcSnap, adapter: 2 },
      }),
    ).rejects.toThrow(RangeError);
  });
});
