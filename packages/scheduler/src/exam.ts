import type { CardSchedule, Id, IsoDateTime } from '@kartei/core';
import { forgettingCurve, FSRS6_DEFAULT_WEIGHTS } from 'ts-fsrs/models/fsrs-6';
import {
  adjustedNewLimit,
  dayBudget,
  type DayKindInput,
  type TimeEstimate,
} from './budget.js';
import {
  daysBetween,
  isDue,
  shiftDay,
  studyDay,
  studyDayStart,
  type DayOptions,
} from './day.js';

/**
 * Exam planning (ADR 0019 section 6). Pure: inputs are plain values, nothing is read from a store.
 * Suspended cards take no part in readiness or plan, they are not being learned.
 */

/** Card as the exam functions see it. */
export interface ExamCard {
  id: Id;
  schedule: CardSchedule;
  suspended?: boolean;
}

/** Days before the exam in which refreshing is offered (outside short-term mode). */
export const REFRESH_WINDOW_DAYS = 7;
/** New cards are spread until this many days before the exam. */
export const NEW_CARDS_LEAD_DAYS = 2;
const DAY_MS = 86_400_000;

/**
 * Whether a note belongs to an exam: it lies in one of the decks (the caller passes the ids
 * including sub-decks) or carries one of the tags (case-insensitive). Both lists empty: never.
 */
export function inExamScope(
  note: { deckId: Id; tags: readonly string[] },
  deckIdsInclSubdecks: Iterable<Id>,
  tags: readonly string[] = [],
): boolean {
  const wanted = new Set(tags.map((t) => t.toLowerCase()));
  if (wanted.size > 0 && note.tags.some((t) => wanted.has(t.toLowerCase()))) return true;
  const id = note.deckId.toLowerCase();
  for (const d of deckIdsInclSubdecks) if (d.toLowerCase() === id) return true;
  return false;
}

/**
 * Predicted probability of recall at `at` (FSRS-6 forgetting curve of ts-fsrs) from stability and
 * last review. A card that was never learned is 0. Optional `params` are optimized FSRS weights.
 */
export function retrievabilityAt(
  schedule: CardSchedule,
  at: IsoDateTime,
  params: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  if (schedule.state === 0 || schedule.lastReview === null || schedule.stability <= 0) return 0;
  const elapsedDays = Math.max(0, (Date.parse(at) - Date.parse(schedule.lastReview)) / DAY_MS);
  return forgettingCurve(params, elapsedDays, schedule.stability);
}

/** Readiness of an exam: mean predicted recall (new cards 0) and the share learned at least once. */
export interface ExamReadiness {
  /** 0..1, 0 for an empty scope. */
  readiness: number;
  /** 0..1 share of cards seen at least once. */
  learnedShare: number;
  total: number;
  learned: number;
}

/** The exam is taken at the start of its study day. */
export function examInstant(examDate: string, day: DayOptions): IsoDateTime {
  return studyDayStart(examDate, day);
}

export function examReadiness(
  cards: readonly ExamCard[],
  examDate: string,
  day: DayOptions,
  params?: readonly number[],
): ExamReadiness {
  const at = examInstant(examDate, day);
  let sum = 0;
  let total = 0;
  let learned = 0;
  for (const c of cards) {
    if (c.suspended) continue;
    total += 1;
    if (c.schedule.state !== 0) learned += 1;
    sum += retrievabilityAt(c.schedule, at, params);
  }
  return {
    readiness: total === 0 ? 0 : sum / total,
    learnedShare: total === 0 ? 0 : learned / total,
    total,
    learned,
  };
}

export interface ExamPlanInput {
  exam: { date: string; targetRetention: number; shortTerm?: boolean };
  /** Cards in scope (see {@link inExamScope}) in the order new cards should be introduced. */
  cards: readonly ExamCard[];
  now: IsoDateTime;
  day: DayOptions;
  /** Preset `newPerDay` of the decks involved; the exam rate replaces it when larger. */
  newPerDay: number;
  dayPlans: Parameters<typeof dayBudget>[1];
  dayKinds: readonly DayKindInput[] | undefined;
  defaultDailyMinutes: number | null | undefined;
  estimate: TimeEstimate;
  params?: readonly number[];
}

export interface ExamPlan {
  /** The exam day is today or past: nothing to plan. */
  passed: boolean;
  daysToExam: number;
  /** Days over which new cards are spread (at least 1). */
  newCardDays: number;
  /** Remaining new cards in scope (M). */
  newTotal: number;
  /** New cards for today after exam rate and budget. */
  newToday: number;
  /** What the budget allows until the exam: `achievable` of `newTotal` (ADR 0019 section 6). */
  feasible: { achievable: number; total: number };
  /** Due cards in scope. */
  dueIds: Id[];
  /** Cards to refresh: next due after the exam, predicted recall at the exam below target. */
  refreshIds: Id[];
  newIds: Id[];
  /** The session list: due + refresh + new, lowest predicted recall at the exam first. */
  sessionIds: Id[];
}

/**
 * What to learn today for an exam. New cards are spread over the days until 2 days before the exam
 * (at least one day): `ceil(new / days)`, replacing `newPerDay` when larger and still limited by the
 * day budget. Refreshing is offered in the last 7 days (always in short-term mode) for cards that
 * are not due before the exam and fall below the target retention at the exam.
 */
export function examPlanForToday(i: ExamPlanInput): ExamPlan {
  const today = studyDay(i.now, i.day);
  const examDay = i.exam.date;
  const daysToExam = daysBetween(today, examDay);
  const at = examInstant(examDay, i.day);
  const cards = i.cards.filter((c) => !c.suspended);
  const rec = new Map<Id, number>();
  const rAt = (c: ExamCard): number => {
    let r = rec.get(c.id);
    if (r === undefined) {
      r = retrievabilityAt(c.schedule, at, i.params);
      rec.set(c.id, r);
    }
    return r;
  };

  const newCards = cards.filter((c) => c.schedule.state === 0);
  const newTotal = newCards.length;
  const newCardDays = Math.max(1, daysToExam - NEW_CARDS_LEAD_DAYS);
  const empty: ExamPlan = {
    passed: daysToExam <= 0,
    daysToExam,
    newCardDays,
    newTotal,
    newToday: 0,
    feasible: { achievable: 0, total: newTotal },
    dueIds: [],
    refreshIds: [],
    newIds: [],
    sessionIds: [],
  };
  if (daysToExam <= 0) return empty;

  const dueCards = cards.filter((c) => c.schedule.state !== 0 && isDue(c.schedule, i.now, i.day));
  const inWindow = i.exam.shortTerm === true || daysToExam <= REFRESH_WINDOW_DAYS;
  const refreshCards = inWindow
    ? cards.filter(
        (c) =>
          c.schedule.state !== 0 &&
          studyDay(c.schedule.due, i.day) > examDay &&
          rAt(c) < i.exam.targetRetention,
      )
    : [];

  const perDay = Math.ceil(newTotal / newCardDays);
  const budget = dayBudget(today, i.dayPlans, i.dayKinds, i.defaultDailyMinutes);
  const newToday = Math.min(
    newTotal,
    adjustedNewLimit({
      newPerDay: Math.max(i.newPerDay, perDay),
      budgetMinutes: budget,
      dueReviews: dueCards.length + refreshCards.length,
      estimate: i.estimate,
    }),
  );

  // What the budgets of the remaining days allow, counting each day's due reviews as load.
  const dueByDay = new Map<string, number>();
  let overdue = 0;
  for (const c of cards) {
    if (c.schedule.state === 0) continue;
    const d = studyDay(c.schedule.due, i.day);
    if (d <= today) overdue += 1;
    else dueByDay.set(d, (dueByDay.get(d) ?? 0) + 1);
  }
  let achievable = 0;
  for (let n = 0; n < newCardDays && achievable < newTotal; n += 1) {
    const date = shiftDay(today, n);
    const b = dayBudget(date, i.dayPlans, i.dayKinds, i.defaultDailyMinutes);
    if (b === null) {
      achievable = newTotal;
      break;
    }
    const load = n === 0 ? overdue : (dueByDay.get(date) ?? 0);
    achievable += adjustedNewLimit({
      newPerDay: Infinity,
      budgetMinutes: b,
      dueReviews: load,
      estimate: i.estimate,
    });
  }
  achievable = Math.min(achievable, newTotal);

  const newPicked = newCards.slice(0, newToday);
  const byRecall = (a: ExamCard, b: ExamCard): number => rAt(a) - rAt(b);
  const session = [...dueCards, ...refreshCards, ...newPicked]
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => byRecall(a.c, b.c) || a.idx - b.idx)
    .map((x) => x.c.id);

  return {
    ...empty,
    passed: false,
    newToday,
    feasible: { achievable, total: newTotal },
    dueIds: dueCards.map((c) => c.id),
    refreshIds: refreshCards.map((c) => c.id),
    newIds: newPicked.map((c) => c.id),
    sessionIds: session,
  };
}
