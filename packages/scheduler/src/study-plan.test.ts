import { DEFAULT_SETTINGS, type CardSchedule } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { shiftDay } from './day.js';
import { initialSchedule, snapshotFromSettings } from './fsrs.js';
import {
  dayOffEffect,
  extraMinutesFor,
  prepareStudyPlan,
  simulateStudyPlan,
  type StudyPlanCard,
  type StudyPlanExam,
  type StudyPlanInput,
} from './study-plan.js';

const day = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const now = '2026-03-02T09:00:00.000Z';
const today = '2026-03-02';
const on = (n: number) => shiftDay(today, n);
const snapshot = snapshotFromSettings(DEFAULT_SETTINGS, null, day);
const deck = (id: string, over: Partial<StudyPlanInput['decks'][number]> = {}) => ({
  id,
  parentId: null,
  newPerDay: 5,
  snapshot,
  ...over,
});
const fresh = (count: number, over: Partial<StudyPlanCard> = {}): StudyPlanCard[] =>
  Array.from({ length: count }, () => ({
    deckId: 'a',
    schedule: initialSchedule(),
    examIds: [],
    regular: true,
    ...over,
  }));
const learned = (dueIn: number, over: Partial<CardSchedule> = {}): CardSchedule => ({
  ...initialSchedule(),
  state: 2,
  status: 'review',
  reps: 4,
  stability: 30,
  difficulty: 5,
  scheduledDays: 30,
  due: `${on(dueIn)}T09:00:00.000Z`,
  lastReview: `${on(dueIn - 30)}T09:00:00.000Z`,
  ...over,
});
const review = (dueIn: number, count = 1, over: Partial<StudyPlanCard> = {}): StudyPlanCard[] =>
  Array.from({ length: count }, () => ({
    deckId: 'a',
    schedule: learned(dueIn),
    examIds: [],
    regular: true,
    ...over,
  }));
const exam = (inDays: number, over: Partial<StudyPlanExam> = {}): StudyPlanExam => ({
  id: 'x',
  date: on(inDays),
  targetRetention: 0.9,
  newPerDay: 5,
  ...over,
});
const prepare = (over: Partial<StudyPlanInput>) =>
  prepareStudyPlan({
    now,
    day,
    cards: [],
    decks: [deck('a')],
    exams: [],
    // A new card costs 60 s with its learning step, a review 30 s plus the forgotten share.
    estimate: { newSeconds: 30, reviewSeconds: 30 },
    ...over,
  });
const noLimit = () => null;

describe('study plan', () => {
  it('shows due cards on their day and overdue ones today', async () => {
    const p = await prepare({ cards: [...review(-3, 2), ...review(4)] });
    const { days } = simulateStudyPlan(p, noLimit);
    expect(days).toHaveLength(28);
    expect(days[0]).toMatchObject({ date: today, reviews: 2, newCards: 0, waiting: 0 });
    expect(days[4]).toMatchObject({ date: on(4), reviews: 1 });
    expect(days[4]!.decks).toEqual([{ deckId: 'a', reviews: 1, newCards: 0 }]);
  });

  it('brings repetitions of new cards on later days', async () => {
    const p = await prepare({ cards: fresh(5) });
    const { days } = simulateStudyPlan(p, noLimit);
    expect(days[0]!.newCards).toBe(5);
    expect(days.slice(1).reduce((s, d) => s + d.newCards, 0)).toBe(0);
    expect(days.slice(1).reduce((s, d) => s + d.reviews, 0)).toBeGreaterThanOrEqual(5);
  });

  it('lets due cards wait on a day off and does them before new cards afterwards', async () => {
    const p = await prepare({ cards: [...review(1, 4), ...fresh(20)] });
    const { days } = simulateStudyPlan(p, (d) => (d === on(1) ? 0 : d === on(2) ? 2 : null));
    expect(days[1]).toMatchObject({ reviews: 0, newCards: 0, waiting: 4 });
    // Two minutes hold three reviews of 33 s; the fourth keeps new cards out.
    expect(days[2]).toMatchObject({ reviews: 3, newCards: 0 });
  });

  it('never plans more than the budget of a day', async () => {
    const p = await prepare({ cards: [...review(0, 50), ...fresh(50)], exams: [] });
    const { days } = simulateStudyPlan(p, () => 10);
    for (const d of days) expect(d.reviewMinutes + d.newMinutes).toBeLessThanOrEqual(10.001);
  });

  it('respects the daily limit of a parent deck and what was introduced today', async () => {
    const p = await prepare({
      decks: [
        deck('p', { newPerDay: 6 }),
        deck('a', { parentId: 'p' }),
        deck('b', { parentId: 'p' }),
      ],
      cards: [...fresh(20), ...fresh(20, { deckId: 'b' })],
      takenToday: new Map([['a', 4]]),
    });
    const { days } = simulateStudyPlan(p, noLimit);
    expect(days[0]!.newCards).toBe(2);
    expect(days[1]!.newCards).toBe(6);
  });

  it('spreads reviews over the daily limit, which leaves room for new cards', async () => {
    const decks = [
      deck('p', { newPerDay: 5, reviewLimitPerDay: 20 }),
      deck('a', { parentId: 'p', reviewLimitPerDay: 200 }),
    ];
    const cards = [...review(0, 50), ...fresh(5)];
    const p = await prepare({ decks, cards, reviewedToday: new Map([['a', 5]]) });
    const { days } = simulateStudyPlan(p, noLimit);
    expect(days[0]).toMatchObject({ reviews: 15, newCards: 5, waiting: 35 });
    expect(days[1]).toMatchObject({ reviews: 20 });
  });

  it('does not limit the reviews of an upcoming exam, like its session', async () => {
    const p = await prepare({
      decks: [deck('a', { reviewLimitPerDay: 20 })],
      cards: review(0, 50, { examIds: ['x'] }),
      exams: [exam(2)],
    });
    const plan = simulateStudyPlan(p, noLimit);
    expect(plan.days[0]!.reviews).toBe(50);
    expect(plan.exams[0]!.enough).toBe(true);
  });

  it('plans one card on a short day even when cards take longer than that', async () => {
    const p = await prepare({
      cards: fresh(3),
      estimate: { newSeconds: 60, reviewSeconds: 30 },
    });
    const { days } = simulateStudyPlan(p, () => 1);
    expect(days[0]!.newCards).toBe(1);
  });

  it('leaves out cards of a hidden tier unless an exam asks for them', async () => {
    const hidden = { regular: false };
    const without = await prepare({ cards: fresh(3, hidden) });
    expect(simulateStudyPlan(without, noLimit).days[0]!.newCards).toBe(0);
    const withExam = await prepare({
      cards: fresh(3, { ...hidden, examIds: ['x'] }),
      exams: [exam(10)],
    });
    expect(simulateStudyPlan(withExam, noLimit).days[0]!.newCards).toBe(3);
  });
});

describe('exams in the study plan', () => {
  it('raises the pace so that every new card gets its turn two days before the exam', async () => {
    const p = await prepare({ cards: fresh(80, { examIds: ['x'] }), exams: [exam(10)] });
    const { days, exams } = simulateStudyPlan(p, noLimit);
    expect(days[0]!.newCards).toBe(10);
    expect(exams[0]).toMatchObject({ introduced: 80, newTotal: 80, doneOn: on(7), enough: true });
    expect(days[10]!.examIds).toEqual(['x']);
  });

  it('says honestly how many cards fit, and how many minutes would help', async () => {
    const p = await prepare({ cards: fresh(80, { examIds: ['x'] }), exams: [exam(10)] });
    const budget = () => 5;
    const [outlook] = simulateStudyPlan(p, budget).exams;
    expect(outlook!.enough).toBe(false);
    expect(outlook!.doneOn).toBeNull();
    // Five one-minute cards a day would be 40; their repetitions take some of that time.
    expect(outlook!.introduced).toBeGreaterThan(20);
    expect(outlook!.introduced).toBeLessThan(40);

    const extra = extraMinutesFor(p, budget, 'x')!;
    expect(simulateStudyPlan(p, () => 5 + extra).exams[0]!.enough).toBe(true);
    expect(simulateStudyPlan(p, () => extra).exams[0]!.enough).toBe(false);
    // Days off stay days off, so more minutes cannot help when every day is one.
    expect(extraMinutesFor(p, () => 0, 'x')).toBeNull();
  });

  it('shares the time between exams, the nearer one first', async () => {
    const p = await prepare({
      cards: [...fresh(30, { examIds: ['late'] }), ...fresh(16, { examIds: ['x'] })],
      exams: [exam(20, { id: 'late' }), exam(4)],
    });
    const { exams } = simulateStudyPlan(p, () => 10);
    expect(exams.map((e) => [e.id, e.enough])).toEqual([
      ['x', true],
      ['late', true],
    ]);
  });

  it('counts a card once when it belongs to two exams', async () => {
    const both = { examIds: ['x', 'y'] };
    const p = await prepare({
      cards: fresh(100, both),
      exams: [exam(10), exam(12, { id: 'y' })],
    });
    const alone = await prepare({
      cards: fresh(100, { examIds: ['x'] }),
      exams: [exam(10)],
    });
    const perDay = (plan: typeof p) => simulateStudyPlan(plan, noLimit).days.map((d) => d.newCards);
    expect(perDay(p)).toEqual(perDay(alone));
    expect(perDay(p)[0]).toBe(13);
  });

  it('counts due cards that stay open before the exam', async () => {
    const p = await prepare({ cards: review(1, 10, { examIds: ['x'] }), exams: [exam(3)] });
    const { exams } = simulateStudyPlan(p, (d) => (d === today ? null : 1));
    expect(exams[0]).toMatchObject({ newTotal: 0, openReviews: 8, enough: false });
  });

  it('refreshes cards in the last week that would be forgotten by then', async () => {
    const weak = { schedule: learned(30, { stability: 5 }), examIds: ['x'] };
    const p = await prepare({ cards: review(30, 1, weak), exams: [exam(12)] });
    const { days } = simulateStudyPlan(p, noLimit);
    expect(days.findIndex((d) => d.reviews > 0)).toBe(5);
  });

  it('ignores past exams and does not judge those beyond the calculated days', async () => {
    const p = await prepare({
      cards: fresh(1, { examIds: ['x', 'far'] }),
      exams: [exam(0), exam(500, { id: 'far' })],
    });
    const { exams } = simulateStudyPlan(p, noLimit);
    expect(exams).toHaveLength(1);
    expect(exams[0]).toMatchObject({ id: 'far', beyond: true, enough: false });
  });
});

describe('a day that drops out', () => {
  it('moves the work to the following days and still works out', async () => {
    const p = await prepare({
      cards: [...review(2, 10), ...fresh(20, { examIds: ['x'] })],
      exams: [exam(14)],
    });
    const base = simulateStudyPlan(p, noLimit);
    const effect = dayOffEffect(p, noLimit, base, on(2));
    expect(effect.moved).toBe(base.days[2]!.reviews + base.days[2]!.newCards);
    expect(effect.busiest).toMatchObject({ date: on(3) });
    expect(effect.exams).toMatchObject([{ before: { enough: true }, after: { enough: true } }]);
  });

  it('tells when it is no longer enough', async () => {
    const p = await prepare({ cards: fresh(5, { examIds: ['x'] }), exams: [exam(5)] });
    const budget = () => 3;
    const base = simulateStudyPlan(p, budget);
    expect(base.exams[0]!.enough).toBe(true);
    const [change] = dayOffEffect(p, budget, base, on(1)).exams;
    expect(change!.after).toMatchObject({ enough: false, introduced: 4 });
  });

  it('does not mention exams that are over by then', async () => {
    const p = await prepare({ cards: fresh(3, { examIds: ['x'] }), exams: [exam(3)] });
    const base = simulateStudyPlan(p, noLimit);
    expect(dayOffEffect(p, noLimit, base, on(3)).exams).toEqual([]);
  });
});
