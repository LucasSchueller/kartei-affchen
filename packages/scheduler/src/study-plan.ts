import type { CardSchedule, Id, IsoDateTime } from '@kartei/core';
import type { TimeEstimate } from './budget.js';
import { daysBetween, shiftDay, studyDay, type DayOptions } from './day.js';
import { examInstant, NEW_CARDS_LEAD_DAYS, REFRESH_WINDOW_DAYS, retrievabilityAt } from './exam.js';
import { initialSchedule } from './fsrs.js';
import { answerDays, noonOf, takeNewCards, type AnswerDay, type LoadDeck } from './load.js';

/**
 * Study plan (ADR 0034): what the coming days bring, whether it is enough for the exams, and what
 * changes when a day drops out. It only looks ahead. No due date is written or moved (ADR 0019
 * section 5): cards that do not fit into a day simply stay due and are done on the next one.
 *
 * {@link prepareStudyPlan} does the slow part once (ts-fsrs), {@link simulateStudyPlan} is
 * synchronous and cheap, so "what if" questions can be answered while the user looks.
 */

/** The plan always covers at least this many days, and at most {@link PLAN_MAX_DAYS}. */
export const PLAN_MIN_DAYS = 28;
export const PLAN_MAX_DAYS = 366;

export interface StudyPlanDeck extends Omit<LoadDeck, 'newCards'> {
  /** Daily review limit of the deck and everything below it; without one there is no limit. */
  reviewLimitPerDay?: number;
}

export interface StudyPlanCard {
  deckId: Id;
  schedule: CardSchedule;
  /** Ids of the exams the card belongs to. */
  examIds: readonly Id[];
  /** Whether a normal session of the deck introduces the card (its tier is shown). */
  regular: boolean;
}

export interface StudyPlanExam {
  id: Id;
  date: string;
  targetRetention: number;
  shortTerm?: boolean;
  /** Largest `newPerDay` of the decks involved, as in the exam plan for today. */
  newPerDay: number;
  /** New cards of this exam already introduced today. */
  takenToday?: number;
}

export interface StudyPlanInput {
  now: IsoDateTime;
  day: DayOptions;
  /** Cards that take part (not suspended, not archived), new ones in the order of introduction. */
  cards: readonly StudyPlanCard[];
  decks: readonly StudyPlanDeck[];
  /** Exams; those of today or earlier are ignored. */
  exams: readonly StudyPlanExam[];
  estimate: TimeEstimate;
  /** New cards introduced today per deck; they use up the daily limit. */
  takenToday?: ReadonlyMap<Id, number>;
  /** Reviews already done today per deck; they use up the daily limit as well. */
  reviewedToday?: ReadonlyMap<Id, number>;
  /** Seconds already learned today; they use up today's budget. */
  learnedSecondsToday?: number;
}

/** Cards that share deck, exams and future. */
interface Batch {
  count: number;
  deckId: Id;
  examIds: readonly Id[];
  answers: readonly AnswerDay[];
  /** Index into `answers` of the visit that is due. */
  step: number;
  /** Whether the daily review limit counts the visit; learning steps are never limited. */
  limited: boolean;
}

interface NewCard {
  deckId: Id;
  examIds: readonly Id[];
  regular: boolean;
}

interface PlannedExam extends StudyPlanExam {
  daysToExam: number;
  /** New cards are introduced on the days 0 to `newDays - 1`. */
  newDays: number;
}

export interface PreparedStudyPlan {
  today: string;
  days: number;
  exams: readonly PlannedExam[];
  due: readonly (readonly Batch[])[];
  newCards: readonly NewCard[];
  decks: readonly StudyPlanDeck[];
  newAnswers: ReadonlyMap<Id, readonly AnswerDay[]>;
  takenToday: ReadonlyMap<Id, number>;
  reviewedToday: ReadonlyMap<Id, number>;
  learnedSecondsToday: number;
}

export interface PlanDeckDay {
  deckId: Id;
  reviews: number;
  newCards: number;
}

export interface PlanDay {
  date: string;
  /** Budget in minutes, `null` = no limit. */
  budget: number | null;
  reviewMinutes: number;
  newMinutes: number;
  reviews: number;
  newCards: number;
  /** Due cards that do not fit and stay due for the next day. */
  waiting: number;
  /** The same numbers per deck, busiest deck first. */
  decks: PlanDeckDay[];
  /** Exams written on this day. */
  examIds: Id[];
}

export interface ExamOutlook {
  id: Id;
  daysToExam: number;
  /** New cards in scope today, and how many of them get their first turn in time. */
  newTotal: number;
  introduced: number;
  /** Day on which the last new card gets its first turn; `null` without new cards or in vain. */
  doneOn: string | null;
  /** Due cards of the exam that are still open on the evening before. */
  openReviews: number;
  /** Everything gets its turn in time. */
  enough: boolean;
  /** The exam lies outside of the calculated days, `enough` says nothing then. */
  beyond: boolean;
}

export interface StudyPlan {
  days: PlanDay[];
  exams: ExamOutlook[];
}

/** Budget of a study day in minutes, `null` = no limit. */
export type BudgetOf = (date: string) => number | null;

/**
 * Cards with nearly the same stability and difficulty have nearly the same future. Grouping them
 * keeps large collections fast: a few hundred runs of ts-fsrs instead of one per card.
 */
function futureKey(s: CardSchedule): string {
  const stability = Math.round(Math.log(Math.max(s.stability, 0.01)) * 6);
  return `${s.state}|${s.learningStep}|${stability}|${Math.round(s.difficulty)}`;
}

/** The card as if it were due today at noon, with its interval unchanged. */
function dueAtNoon(s: CardSchedule, noon: IsoDateTime): CardSchedule {
  if (s.lastReview === null) return { ...s, due: noon };
  const interval = Math.max(0, Date.parse(s.due) - Date.parse(s.lastReview));
  return { ...s, due: noon, lastReview: new Date(Date.parse(noon) - interval).toISOString() };
}

export async function prepareStudyPlan(i: StudyPlanInput): Promise<PreparedStudyPlan> {
  const today = studyDay(i.now, i.day);
  const exams = i.exams
    .map((e): PlannedExam => {
      const daysToExam = daysBetween(today, e.date);
      return { ...e, daysToExam, newDays: Math.max(1, daysToExam - NEW_CARDS_LEAD_DAYS) };
    })
    .filter((e) => e.daysToExam > 0)
    .sort((a, b) => a.daysToExam - b.daysToExam);
  const furthest = exams.at(-1)?.daysToExam ?? 0;
  const days = Math.min(PLAN_MAX_DAYS, Math.max(PLAN_MIN_DAYS, furthest + 1));
  const examById = new Map(exams.map((e) => [e.id, e]));
  const deckById = new Map(i.decks.map((d) => [d.id, d]));
  const frame = { estimate: i.estimate, day: i.day, today, days };

  const runs = new Map<string, Promise<AnswerDay[]>>();
  const run = (
    deck: StudyPlanDeck,
    key: string,
    start: () => CardSchedule,
    firstSeconds: number,
  ): Promise<AnswerDay[]> => {
    const full = `${JSON.stringify(deck.snapshot)}|${key}`;
    let p = runs.get(full);
    if (!p) {
      p = answerDays({ ...frame, start: start(), firstSeconds, snapshot: deck.snapshot });
      runs.set(full, p);
    }
    return p;
  };

  const noon = noonOf(today, i.day);
  const due: Map<string, Batch>[] = Array.from({ length: days }, () => new Map<string, Batch>());
  const newCards: NewCard[] = [];
  for (const card of i.cards) {
    const deck = deckById.get(card.deckId);
    if (!deck) continue;
    const examIds = card.examIds.filter((id) => examById.has(id));
    if (card.schedule.state === 0) {
      newCards.push({ deckId: card.deckId, examIds, regular: card.regular });
      continue;
    }
    const dueOn = studyDay(card.schedule.due, i.day);
    let offset = Math.max(0, daysBetween(today, dueOn));
    // Refreshing before an exam, by the rule of the exam plan (ADR 0019 section 6).
    for (const id of examIds) {
      const exam = examById.get(id)!;
      if (dueOn <= exam.date) continue;
      const from = exam.shortTerm ? 0 : Math.max(0, exam.daysToExam - REFRESH_WINDOW_DAYS);
      if (from >= offset) continue;
      const recall = retrievabilityAt(card.schedule, examInstant(exam.date, i.day));
      if (recall < exam.targetRetention) offset = from;
    }
    if (offset >= days) continue;
    const future = futureKey(card.schedule);
    const key = `${card.deckId}|${examIds.join()}|${future}`;
    const batch = due[offset]!.get(key);
    if (batch) {
      batch.count += 1;
      continue;
    }
    const answers = await run(
      deck,
      future,
      () => dueAtNoon(card.schedule, noon),
      i.estimate.reviewSeconds,
    );
    due[offset]!.set(key, {
      count: 1,
      deckId: card.deckId,
      examIds,
      answers,
      step: 0,
      limited: card.schedule.state === 2,
    });
  }

  const newAnswers = new Map<Id, readonly AnswerDay[]>();
  for (const id of new Set(newCards.map((c) => c.deckId))) {
    newAnswers.set(id, await run(deckById.get(id)!, 'new', initialSchedule, i.estimate.newSeconds));
  }
  return {
    today,
    days,
    exams,
    due: due.map((m) => [...m.values()]),
    newCards,
    decks: i.decks,
    newAnswers,
    takenToday: i.takenToday ?? new Map(),
    reviewedToday: i.reviewedToday ?? new Map(),
    learnedSecondsToday: i.learnedSecondsToday ?? 0,
  };
}

/** Rounding errors of added seconds must not push the last card out of a day. */
const EPSILON = 1e-6;

export function simulateStudyPlan(p: PreparedStudyPlan, budgetOf: BudgetOf): StudyPlan {
  const parentOf = new Map(p.decks.map((d) => [d.id, d.parentId]));
  const reviewLimits = new Map(p.decks.map((d) => [d.id, d.reviewLimitPerDay ?? Infinity]));
  const examDay = new Map(p.exams.map((e) => [e.id, e.daysToExam]));
  /** The deck and all decks above it: a daily limit covers the whole subtree. */
  const lineOf = (deckId: Id): Id[] => {
    const line: Id[] = [];
    for (let id: Id | null = deckId; id !== null; id = parentOf.get(id) ?? null) line.push(id);
    return line;
  };
  const pending: Batch[][] = p.due.map((batches) => [...batches]);
  const introducedCards = new Array<boolean>(p.newCards.length).fill(false);

  // Queues of new cards by exam and by deck; cards introduced through another queue are skipped.
  const byExam = new Map<Id, number[]>(p.exams.map((e) => [e.id, []]));
  const byDeck = new Map<Id, number[]>();
  const leftInDeck = new Map<Id, number>();
  p.newCards.forEach((card, idx) => {
    for (const id of card.examIds) byExam.get(id)!.push(idx);
    if (!card.regular) return;
    const list = byDeck.get(card.deckId);
    if (list) list.push(idx);
    else byDeck.set(card.deckId, [idx]);
    leftInDeck.set(card.deckId, (leftInDeck.get(card.deckId) ?? 0) + 1);
  });
  const position = new Map<number[], number>();
  const nextOf = (queue: number[]): number | undefined => {
    let at = position.get(queue) ?? 0;
    while (at < queue.length && introducedCards[queue[at]!]) at += 1;
    position.set(queue, at);
    return queue[at];
  };

  const leftInExam = new Map(p.exams.map((e) => [e.id, byExam.get(e.id)!.length]));
  const outlooks = new Map(
    p.exams.map((e): [Id, ExamOutlook] => {
      const newTotal = byExam.get(e.id)!.length;
      return [
        e.id,
        {
          id: e.id,
          daysToExam: e.daysToExam,
          newTotal,
          introduced: 0,
          doneOn: null,
          openReviews: 0,
          enough: false,
          beyond: e.daysToExam >= p.days,
        },
      ];
    }),
  );

  const days: PlanDay[] = [];
  let waiting: Batch[] = [];
  for (let n = 0; n < p.days; n += 1) {
    const date = shiftDay(p.today, n);
    const budget = budgetOf(date);
    let free = budget === null ? Infinity : budget * 60 - (n === 0 ? p.learnedSecondsToday : 0);
    const full = free;
    const untouched = budget !== null && budget > 0 && free === budget * 60;
    /** How many cards fit; a day with time always holds one, however slow the cards are. */
    const fitting = (seconds: number): number =>
      Math.max(untouched && free === full ? 1 : 0, Math.floor(free / seconds + EPSILON));
    const decks = new Map<Id, PlanDeckDay>();
    const deckDay = (deckId: Id): PlanDeckDay => {
      let d = decks.get(deckId);
      if (!d) {
        d = { deckId, reviews: 0, newCards: 0 };
        decks.set(deckId, d);
      }
      return d;
    };
    const follow = (batch: Batch, count: number): void => {
      const next = batch.answers[batch.step + 1];
      if (!next) return;
      const at = n + next.offset - batch.answers[batch.step]!.offset;
      if (at < p.days) pending[at]!.push({ ...batch, count, step: batch.step + 1, limited: true });
    };

    // Due cards first, those that have waited longest at the front.
    let reviewSeconds = 0;
    let reviews = 0;
    const left: Batch[] = [];
    let outOfTime = false;
    const reviewsUnder = new Map<Id, number>();
    const countReviews = (deckId: Id, count: number): void => {
      for (const id of lineOf(deckId)) reviewsUnder.set(id, (reviewsUnder.get(id) ?? 0) + count);
    };
    if (n === 0) for (const [deckId, count] of p.reviewedToday) countReviews(deckId, count);
    for (const batch of [...waiting, ...pending[n]!]) {
      const seconds = batch.answers[batch.step]!.seconds;
      // The session of an exam offers all of its due cards, only normal sessions have a limit.
      const forExam = batch.examIds.some((id) => examDay.get(id)! > n);
      const allowed =
        batch.limited && !forExam
          ? lineOf(batch.deckId).reduce(
              (min, id) =>
                Math.min(min, (reviewLimits.get(id) ?? Infinity) - (reviewsUnder.get(id) ?? 0)),
              batch.count,
            )
          : batch.count;
      const wanted = Math.max(0, Math.min(batch.count, allowed));
      const fit = Math.max(0, Math.min(wanted, fitting(seconds)));
      if (fit < wanted) outOfTime = true;
      if (fit > 0) {
        free -= fit * seconds;
        reviewSeconds += fit * seconds;
        reviews += fit;
        deckDay(batch.deckId).reviews += fit;
        if (batch.limited) countReviews(batch.deckId, fit);
        follow(batch, fit);
      }
      if (fit < batch.count) left.push({ ...batch, count: batch.count - fit });
    }
    waiting = left;

    let newSeconds = 0;
    let newCards = 0;
    const takenUnder = new Map<Id, number>();
    const countTaken = (deckId: Id, count: number): void => {
      for (const id of lineOf(deckId)) takenUnder.set(id, (takenUnder.get(id) ?? 0) + count);
    };
    if (n === 0) for (const [deckId, count] of p.takenToday) countTaken(deckId, count);
    /** New cards of this day per exam; one card counts for every exam it belongs to. */
    const takenForExam = new Map<Id, number>();
    if (n === 0) for (const e of p.exams) takenForExam.set(e.id, e.takenToday ?? 0);
    /** Introduces the next card of a queue; false when nothing is left or the day is full. */
    const introduce = (queue: number[]): boolean => {
      const idx = nextOf(queue);
      if (idx === undefined) return false;
      const card = p.newCards[idx]!;
      const answers = p.newAnswers.get(card.deckId)!;
      const seconds = answers[0]!.seconds;
      if (outOfTime || fitting(seconds) < 1) return false;
      introducedCards[idx] = true;
      free -= seconds;
      newSeconds += seconds;
      newCards += 1;
      deckDay(card.deckId).newCards += 1;
      if (card.regular) leftInDeck.set(card.deckId, leftInDeck.get(card.deckId)! - 1);
      countTaken(card.deckId, 1);
      follow(
        { count: 1, deckId: card.deckId, examIds: card.examIds, answers, step: 0, limited: false },
        1,
      );
      for (const id of card.examIds) {
        const outlook = outlooks.get(id)!;
        const left = leftInExam.get(id)! - 1;
        leftInExam.set(id, left);
        takenForExam.set(id, (takenForExam.get(id) ?? 0) + 1);
        if (n < p.exams.find((e) => e.id === id)!.newDays) {
          outlook.introduced += 1;
          if (left === 0) outlook.doneOn = date;
        }
      }
      return true;
    };

    // The nearest exam first, evenly spread like the exam plan for today.
    for (const exam of p.exams) {
      if (n >= exam.newDays) continue;
      const taken = takenForExam.get(exam.id) ?? 0;
      const rate = Math.ceil((leftInExam.get(exam.id)! + taken) / (exam.newDays - n));
      const want = Math.max(exam.newPerDay, rate) - taken;
      for (let k = 0; k < want; k += 1) if (!introduce(byExam.get(exam.id)!)) break;
    }
    // Then what the daily limits of the decks still allow.
    const limited = p.decks.map((d) => ({
      ...d,
      newCards: 0,
      newPerDay: Math.max(0, d.newPerDay - (takenUnder.get(d.id) ?? 0)),
    }));
    for (const [deckId, count] of takeNewCards(limited, new Map(leftInDeck))) {
      for (let k = 0; k < count; k += 1) if (!introduce(byDeck.get(deckId)!)) break;
    }

    for (const exam of p.exams) {
      if (n !== exam.daysToExam - 1) continue;
      for (const batch of waiting) {
        if (batch.examIds.includes(exam.id)) outlooks.get(exam.id)!.openReviews += batch.count;
      }
    }
    days.push({
      date,
      budget,
      reviewMinutes: reviewSeconds / 60,
      newMinutes: newSeconds / 60,
      reviews,
      newCards,
      waiting: waiting.reduce((sum, b) => sum + b.count, 0),
      decks: [...decks.values()].sort((a, b) => b.reviews + b.newCards - (a.reviews + a.newCards)),
      examIds: p.exams.filter((e) => e.daysToExam === n).map((e) => e.id),
    });
  }

  return {
    days,
    exams: p.exams.map((e) => {
      const o = outlooks.get(e.id)!;
      return { ...o, enough: !o.beyond && o.introduced === o.newTotal && o.openReviews === 0 };
    }),
  };
}

const EXTRA_STEP = 5;
const EXTRA_MAX = 120;

/**
 * Smallest number of extra minutes per learning day (in steps of 5) with which an exam works out;
 * days off stay days off. `null` when even two hours more would not do.
 */
export function extraMinutesFor(
  p: PreparedStudyPlan,
  budgetOf: BudgetOf,
  examId: Id,
): number | null {
  for (let extra = EXTRA_STEP; extra <= EXTRA_MAX; extra += EXTRA_STEP) {
    const plan = simulateStudyPlan(p, (date) => {
      const budget = budgetOf(date);
      return budget ? budget + extra : budget;
    });
    if (plan.exams.find((e) => e.id === examId)?.enough) return extra;
  }
  return null;
}

export interface DayOffEffect {
  /** Cards planned for the day that wait for the following days. */
  moved: number;
  /** The following day that gains the most, `null` when no day gains a whole minute. */
  busiest: { date: string; extraMinutes: number; minutes: number } | null;
  /** Exams after the day, before and after the change. */
  exams: { id: Id; before: ExamOutlook; after: ExamOutlook }[];
}

const minutesOf = (d: PlanDay): number => d.reviewMinutes + d.newMinutes;

/** What changes when nothing is learned on `date`. */
export function dayOffEffect(
  p: PreparedStudyPlan,
  budgetOf: BudgetOf,
  base: StudyPlan,
  date: string,
): DayOffEffect {
  const without = simulateStudyPlan(p, (d) => (d === date ? 0 : budgetOf(d)));
  const at = base.days.findIndex((d) => d.date === date);
  const planned = base.days[at];
  let busiest: DayOffEffect['busiest'] = null;
  // Later differences are echoes of moved repetitions, not of the missing day.
  for (let n = at + 1; at >= 0 && n < Math.min(base.days.length, at + 8); n += 1) {
    const minutes = minutesOf(without.days[n]!);
    const extraMinutes = minutes - minutesOf(base.days[n]!);
    if (extraMinutes >= 1 && extraMinutes > (busiest?.extraMinutes ?? 0)) {
      busiest = { date: without.days[n]!.date, extraMinutes, minutes };
    }
  }
  return {
    moved: planned ? planned.reviews + planned.newCards : 0,
    busiest,
    exams: base.exams
      .filter((e) => !e.beyond && e.daysToExam > at)
      .map((before) => ({
        id: before.id,
        before,
        after: without.exams.find((e) => e.id === before.id)!,
      })),
  };
}
