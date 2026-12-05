import { DEFAULT_SETTINGS, type CardSchedule, type ReviewLog } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { countToday, isDue, studyDay, studyDayStart } from './day.js';
import { initialSchedule, snapshotFromSettings } from './fsrs.js';

const berlin = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const ny = { timezone: 'America/New_York', dayStartHour: 4 };

describe('studyDay', () => {
  it('assigns 03:59 local time to the previous day and 04:00 to the day (winter)', () => {
    expect(studyDay('2026-01-15T02:59:00.000Z', berlin)).toBe('2026-01-14');
    expect(studyDay('2026-01-15T03:00:00.000Z', berlin)).toBe('2026-01-15');
  });

  it('uses the summer offset in summer', () => {
    expect(studyDay('2026-07-15T01:59:00.000Z', berlin)).toBe('2026-07-14');
    expect(studyDay('2026-07-15T02:00:00.000Z', berlin)).toBe('2026-07-15');
  });

  it('works across year boundaries and with dayStartHour 0', () => {
    expect(studyDay('2026-01-01T02:00:00.000Z', berlin)).toBe('2025-12-31');
    expect(
      studyDay('2025-12-31T23:00:00.000Z', { timezone: 'Europe/Berlin', dayStartHour: 0 }),
    ).toBe('2026-01-01');
  });

  it('handles another zone', () => {
    // New York winter UTC-5: 04:00 local = 09:00Z
    expect(studyDay('2026-01-15T08:59:00.000Z', ny)).toBe('2026-01-14');
    expect(studyDay('2026-01-15T09:00:00.000Z', ny)).toBe('2026-01-15');
  });

  it('survives the spring-forward change (2026-03-29 in Berlin)', () => {
    expect(studyDay('2026-03-29T01:30:00.000Z', berlin)).toBe('2026-03-28'); // 03:30 CEST
    expect(studyDay('2026-03-29T01:59:00.000Z', berlin)).toBe('2026-03-28'); // 03:59 CEST, DST already
    expect(studyDay('2026-03-29T02:00:00.000Z', berlin)).toBe('2026-03-29'); // 04:00 CEST
    expect(studyDay('2026-03-28T22:59:00.000Z', berlin)).toBe('2026-03-28'); // 23:59 CET
    expect(studyDay('2026-03-29T00:59:00.000Z', berlin)).toBe('2026-03-28'); // 01:59 CET
  });

  it('survives the fall-back change (2026-10-25 in Berlin)', () => {
    expect(studyDay('2026-10-25T01:59:00.000Z', berlin)).toBe('2026-10-24'); // 03:59 CET
    expect(studyDay('2026-10-25T02:00:00.000Z', berlin)).toBe('2026-10-24'); // 03:00 CET
    expect(studyDay('2026-10-25T03:00:00.000Z', berlin)).toBe('2026-10-25'); // 04:00 CET
  });

  it('rejects invalid instants', () => {
    expect(() => studyDay('nope', berlin)).toThrow(RangeError);
  });
});

describe('studyDayStart', () => {
  it('returns the instant of dayStartHour local time', () => {
    expect(studyDayStart('2026-01-15', berlin)).toBe('2026-01-15T03:00:00.000Z');
    expect(studyDayStart('2026-07-15', berlin)).toBe('2026-07-15T02:00:00.000Z');
    expect(studyDayStart('2026-01-15', ny)).toBe('2026-01-15T09:00:00.000Z');
  });

  it('is the exact inverse boundary of studyDay', () => {
    for (const day of [
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
    ]) {
      const start = studyDayStart(day, berlin);
      expect(studyDay(start, berlin)).toBe(day);
      expect(studyDay(new Date(Date.parse(start) - 1000).toISOString(), berlin)).not.toBe(day);
    }
  });

  it('handles DST days', () => {
    expect(studyDayStart('2026-03-29', berlin)).toBe('2026-03-29T02:00:00.000Z');
    expect(studyDayStart('2026-10-25', berlin)).toBe('2026-10-25T03:00:00.000Z');
  });

  it('uses the first instant after a spring-forward gap', () => {
    const o = { timezone: 'Europe/Berlin', dayStartHour: 2 };
    expect(studyDayStart('2026-03-29', o)).toBe('2026-03-29T01:00:00.000Z'); // 03:00 CEST
    expect(studyDay('2026-03-29T01:00:00.000Z', o)).toBe('2026-03-29');
  });

  it('uses the earlier instant in a repeated hour', () => {
    const o = { timezone: 'Europe/Berlin', dayStartHour: 2 };
    expect(studyDayStart('2026-10-25', o)).toBe('2026-10-25T00:00:00.000Z'); // first 02:00 CEST
  });

  it('rejects malformed days', () => {
    expect(() => studyDayStart('2026-1-1', berlin)).toThrow(RangeError);
  });
});

function sched(over: Partial<CardSchedule>): CardSchedule {
  return { ...initialSchedule(), ...over };
}

describe('isDue', () => {
  it('makes a 3-day card due on the morning of the third study day', () => {
    // reviewed 2026-01-10 20:00 Berlin, interval 3 days -> due 2026-01-13 19:00 Berlin
    const s = sched({
      state: 2,
      status: 'review',
      scheduledDays: 3,
      lastReview: '2026-01-10T19:00:00.000Z',
      due: '2026-01-13T19:00:00.000Z',
    });
    expect(isDue(s, '2026-01-13T02:59:00.000Z', berlin)).toBe(false); // 03:59 on the 13th = study day 12th
    expect(isDue(s, '2026-01-13T03:00:00.000Z', berlin)).toBe(true); // 04:00 on the 13th
    expect(isDue(s, '2026-01-12T20:00:00.000Z', berlin)).toBe(false);
    expect(isDue(s, '2026-01-20T10:00:00.000Z', berlin)).toBe(true); // overdue
  });

  it('makes learning steps due only from the exact due instant', () => {
    const s = sched({
      state: 1,
      status: 'learning',
      scheduledDays: 0,
      due: '2026-01-13T10:10:00.000Z',
    });
    expect(isDue(s, '2026-01-13T10:09:59.999Z', berlin)).toBe(false);
    expect(isDue(s, '2026-01-13T10:10:00.000Z', berlin)).toBe(true);
  });

  it('never treats new cards as due', () => {
    expect(isDue(initialSchedule(), '2026-01-13T10:10:00.000Z', berlin)).toBe(false);
  });
});

describe('countToday', () => {
  const snap = snapshotFromSettings(DEFAULT_SETTINGS);
  const log = (n: number, cardId: string, state: number, counted = true): ReviewLog => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    cardId,
    at: '2026-01-13T10:00:00.000Z',
    rating: 3,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: counted,
    kind: 'review',
    fsrsBefore: sched({ state }),
    fsrsAfter: sched({ state: 2 }),
    scheduler: snap,
    deviceId: '00000000-0000-4000-8000-0000000000aa',
  });

  it('counts new (state 0) and review (state 2) per deck, ignoring learning steps and uncounted logs', () => {
    const deckOf = (c: string): string | undefined =>
      c === 'orphan' ? undefined : c.startsWith('a') ? 'A' : 'B';
    const m = countToday(
      [
        log(1, 'a1', 0),
        log(2, 'a2', 0),
        log(3, 'a3', 2),
        log(4, 'b1', 1),
        log(5, 'b2', 3),
        log(6, 'b3', 2, false),
        log(7, 'orphan', 0),
        log(8, 'b4', 2),
      ],
      deckOf,
      '2026-01-13',
      berlin,
    );
    expect(m.get('A')).toEqual({ new: 2, review: 1 });
    expect(m.get('B')).toEqual({ new: 0, review: 1 });
    expect(m.size).toBe(2);
  });

  it('skips logs of other study days', () => {
    // 2026-01-13T02:59Z is 03:59 Berlin = still study day 12th; 10:00Z is the 13th.
    const early = { ...log(1, 'a1', 0), at: '2026-01-13T02:59:00.000Z' };
    const yesterday = { ...log(2, 'a2', 0), at: '2026-01-12T10:00:00.000Z' };
    const m = countToday([early, yesterday, log(3, 'a3', 0)], () => 'A', '2026-01-13', berlin);
    expect(m.get('A')).toEqual({ new: 1, review: 0 });
  });
});

describe('dayStartHour validation', () => {
  it.each([-1, 24, 3.5, Number.NaN])('rejects %s', (h) => {
    const o = { timezone: 'Europe/Berlin', dayStartHour: h };
    expect(() => studyDay('2026-01-13T10:00:00.000Z', o)).toThrow(RangeError);
    expect(() => studyDayStart('2026-01-13', o)).toThrow(RangeError);
    expect(() => countToday([], () => undefined, '2026-01-13', o)).toThrow(RangeError);
  });
});
