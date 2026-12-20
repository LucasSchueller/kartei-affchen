import { describe, expect, it } from 'vitest';
import {
  examPlanForToday,
  examReadiness,
  inExamScope,
  retrievabilityAt,
  type ExamCard,
  type ExamPlanInput,
} from './exam.js';
import { initialSchedule } from './fsrs.js';
import { plan, reviewSchedule, uuid } from './fixtures/plan.js';

const BERLIN = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const NOW = '2026-03-10T10:00:00.000Z'; // 11:00 Berlin, study day 2026-03-10
const EST = { newSeconds: 40, reviewSeconds: 20 };

const newCards = (n: number, from = 1): ExamCard[] =>
  Array.from({ length: n }, (_, i) => ({ id: uuid(from + i), schedule: initialSchedule() }));

function base(over: Partial<ExamPlanInput> & { cards: ExamCard[] }): ExamPlanInput {
  return {
    exam: { date: '2026-03-20', targetRetention: 0.9 },
    now: NOW,
    day: BERLIN,
    newPerDay: 20,
    dayPlans: [],
    dayKinds: undefined,
    defaultDailyMinutes: null,
    estimate: EST,
    ...over,
  };
}

describe('inExamScope (ADR 0019 section 6)', () => {
  const note = { deckId: uuid(5), tags: ['Pharma'] };
  it('matches by deck including sub-decks or by tag, case-insensitively', () => {
    expect(inExamScope(note, [uuid(5), uuid(6)])).toBe(true);
    expect(inExamScope(note, [uuid(7)], ['pharma'])).toBe(true);
    expect(inExamScope(note, [uuid(7)], ['anatomy'])).toBe(false);
  });
  it('matches nothing when deck list and tags are empty', () => {
    expect(inExamScope(note, [], [])).toBe(false);
  });
});

describe('retrievabilityAt (ADR 0019 section 6)', () => {
  it('is 0 for a new card and falls with time for a learned one', () => {
    expect(retrievabilityAt(initialSchedule(), NOW)).toBe(0);
    const s = reviewSchedule('2026-03-01T10:00:00.000Z', 10);
    const day0 = retrievabilityAt(s, '2026-03-01T10:00:00.000Z');
    const day10 = retrievabilityAt(s, '2026-03-11T10:00:00.000Z');
    const day40 = retrievabilityAt(s, '2026-04-10T10:00:00.000Z');
    expect(day0).toBeCloseTo(1, 5);
    // FSRS definition: retrievability is 90 % after `stability` days
    expect(day10).toBeCloseTo(0.9, 2);
    expect(day40).toBeLessThan(day10);
  });
});

describe('examReadiness (ADR 0019 section 6)', () => {
  it('averages recall with new cards as 0 and reports the learned share', () => {
    const learned: ExamCard = {
      id: uuid(1),
      schedule: reviewSchedule('2026-03-10T10:00:00.000Z', 10_000),
    };
    const r = examReadiness([learned, ...newCards(1, 2)], '2026-03-20', BERLIN);
    expect(r.learnedShare).toBe(0.5);
    expect(r.readiness).toBeGreaterThan(0.45);
    expect(r.readiness).toBeLessThan(0.5);
  });
  it('ignores suspended cards and is 0 for an empty scope', () => {
    expect(examReadiness([], '2026-03-20', BERLIN).readiness).toBe(0);
    const s: ExamCard = { id: uuid(1), schedule: initialSchedule(), suspended: true };
    expect(examReadiness([s], '2026-03-20', BERLIN).total).toBe(0);
  });
});

describe('examPlanForToday: new cards (ADR 0019 section 6)', () => {
  it('spreads 80 new cards over the 8 days up to 2 days before an exam in 10 days', () => {
    const p = examPlanForToday(base({ cards: newCards(80), newPerDay: 5 }));
    expect(p.daysToExam).toBe(10);
    expect(p.newCardDays).toBe(8);
    expect(p.newToday).toBe(10);
    expect(p.newIds).toHaveLength(10);
  });

  it('replaces newPerDay only when the exam rate is larger', () => {
    expect(examPlanForToday(base({ cards: newCards(80), newPerDay: 30 })).newToday).toBe(30);
  });

  it('uses at least one day, also for an exam tomorrow', () => {
    const p = examPlanForToday(
      base({
        cards: newCards(50),
        exam: { date: '2026-03-11', targetRetention: 0.9 },
        newPerDay: 5,
      }),
    );
    expect(p.newCardDays).toBe(1);
    expect(p.newToday).toBe(50);
  });

  it('is limited by the day budget and tells honestly how many fit', () => {
    // 10 min a day = 600 s = 15 new cards of 40 s; 8 days = 120 of 200
    const p = examPlanForToday(base({ cards: newCards(200), defaultDailyMinutes: 10 }));
    expect(p.newToday).toBe(15);
    expect(p.feasible).toEqual({ achievable: 120, total: 200 });
  });

  it('reports everything feasible without a budget and nothing on a day off', () => {
    expect(examPlanForToday(base({ cards: newCards(80) })).feasible).toEqual({
      achievable: 80,
      total: 80,
    });
    const off = examPlanForToday(
      base({
        cards: newCards(200),
        defaultDailyMinutes: 10,
        dayPlans: [plan('2026-03-10', 'off', 0)],
      }),
    );
    expect(off.newToday).toBe(0);
    expect(off.feasible.achievable).toBe(105); // 7 remaining days x 15
  });
});

describe('examPlanForToday: refreshing (ADR 0019 section 6)', () => {
  // learned on 2026-03-01 with stability 30, next due 2026-04-15: after an exam on 2026-03-20
  const stable = (id: number, stability: number): ExamCard => ({
    id: uuid(id),
    schedule: {
      ...reviewSchedule('2026-03-01T10:00:00.000Z', stability),
      due: '2026-04-15T10:00:00.000Z',
    },
  });

  it('offers refreshing only inside the 7-day window and only below the target retention', () => {
    const cards = [stable(1, 5), stable(2, 100_000)];
    const far = examPlanForToday(base({ cards })); // exam in 10 days
    expect(far.refreshIds).toEqual([]);
    const near = examPlanForToday(
      base({ cards, exam: { date: '2026-03-16', targetRetention: 0.9 } }),
    );
    // card 1 (S=5) falls below 0.9 at the exam, card 2 stays above
    expect(near.refreshIds).toEqual([uuid(1)]);
  });

  it('refreshes at any distance in short-term mode', () => {
    const p = examPlanForToday(
      base({
        cards: [stable(1, 5)],
        exam: { date: '2026-03-20', targetRetention: 0.9, shortTerm: true },
      }),
    );
    expect(p.refreshIds).toEqual([uuid(1)]);
  });

  it('orders the session by lowest recall at the exam and keeps due cards separate', () => {
    const due: ExamCard = {
      id: uuid(3),
      schedule: {
        ...reviewSchedule('2026-03-05T10:00:00.000Z', 20),
        due: '2026-03-09T10:00:00.000Z',
      },
    };
    const p = examPlanForToday(
      base({
        cards: [stable(1, 8), due, stable(2, 4), ...newCards(1, 10)],
        exam: { date: '2026-03-14', targetRetention: 0.99, shortTerm: true },
        newPerDay: 5,
      }),
    );
    expect(p.dueIds).toEqual([uuid(3)]);
    expect(p.refreshIds).toEqual([uuid(1), uuid(2)]);
    // new card (0) first, then S=4, then S=8, then the due card with the highest stability
    expect(p.sessionIds).toEqual([uuid(10), uuid(2), uuid(1), uuid(3)]);
  });

  it('plans nothing once the exam day has come', () => {
    const p = examPlanForToday(
      base({ cards: newCards(5), exam: { date: '2026-03-10', targetRetention: 0.9 } }),
    );
    expect(p).toMatchObject({ passed: true, sessionIds: [], newToday: 0 });
  });
});

describe('examPlanForToday: study day boundaries (ADR 0014)', () => {
  const due = (iso: string): ExamCard => ({
    id: uuid(1),
    schedule: { ...reviewSchedule('2026-03-01T10:00:00.000Z', 10), due: iso },
  });
  it('treats 02:00 local after midnight as still the previous study day', () => {
    // 2026-03-11 02:30 Berlin = 01:30Z. With dayStartHour 4 it is study day 2026-03-10.
    const now = '2026-03-11T01:30:00.000Z';
    const p = examPlanForToday(
      base({
        now,
        cards: [due('2026-03-10T20:00:00.000Z')],
        exam: { date: '2026-03-11', targetRetention: 0.9 },
      }),
    );
    expect(p.daysToExam).toBe(1);
    // same instant with dayStartHour 0 is study day 2026-03-11 = exam day
    const p0 = examPlanForToday(
      base({
        now,
        day: { timezone: 'Europe/Berlin', dayStartHour: 0 },
        cards: [due('2026-03-10T20:00:00.000Z')],
        exam: { date: '2026-03-11', targetRetention: 0.9 },
      }),
    );
    expect(p0.passed).toBe(true);
  });
});
