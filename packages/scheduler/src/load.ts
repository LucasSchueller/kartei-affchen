import type { CardSchedule, Id, IsoDateTime, SchedulerSnapshot } from '@kartei/core';
import type { TimeEstimate } from './budget.js';
import { daysBetween, shiftDay, studyDay, studyDayStart, type DayOptions } from './day.js';
import { applyReview, initialSchedule } from './fsrs.js';

/**
 * Rough load forecast (concept 4.8): minutes per study day if `newPerDay` new cards are introduced
 * every day. A deliberately simple model, not a simulator:
 *
 * 1. Existing cards count once, on the day they are due (overdue: today). Their later repetitions
 *    inside the window are not simulated.
 * 2. One representative new card is run through ts-fsrs, always rated "good", without fuzz, using
 *    the preset's retention and learning steps. Its answers per day offset are its footprint; every
 *    day's batch of new cards is that footprint times the batch size. The first answer costs the
 *    time of a new card, every later one the time of a review.
 * 3. Forgetting: every review of a learned card is forgotten with probability `1 - retention`, which
 *    costs one more answer (the relearning step). The shorter intervals after a lapse are ignored.
 */

export const LOAD_DAYS = 30;
/** Stops a broken configuration (for example endless learning steps) from looping. */
const MAX_ANSWERS = 40;

/** One deck as the daily new-card limit sees it: the limit covers its whole subtree. */
export interface LoadDeck {
  id: Id;
  parentId: Id | null;
  newPerDay: number;
  /** Desired retention and learning steps of the deck's preset. */
  snapshot: SchedulerSnapshot;
  /** New cards of this deck itself that can still be introduced. */
  newCards: number;
}

export interface LoadInput {
  now: IsoDateTime;
  day: DayOptions;
  /** Cards already in learning or review that take part, each with its deck. */
  cards: readonly { deckId: Id; schedule: CardSchedule }[];
  decks: readonly LoadDeck[];
  estimate: TimeEstimate;
  days?: number;
}

export interface DayLoad {
  day: string;
  /** Minutes for cards that are already due on that day. */
  dueMinutes: number;
  /** Minutes for new cards and their repetitions. */
  newMinutes: number;
  newCards: number;
}

interface Footprint {
  /** Expected seconds of one card on day `offset` after its introduction. */
  seconds: number[];
}

const DAY_MS = 86_400_000;

/** Answers of one card on one study day; `offset` counts days from the first answer. */
export interface AnswerDay {
  offset: number;
  /** Expected seconds of that day, learning steps and the share of forgotten answers included. */
  seconds: number;
}

/**
 * Runs one card through ts-fsrs, always rated "good" and without fuzz, starting at noon of `today`.
 * Shared by the forecast and the study plan, so both rest on the same model.
 */
export async function answerDays(i: {
  start: CardSchedule;
  /** Seconds of the very first answer: a new card takes longer than a review. */
  firstSeconds: number;
  snapshot: SchedulerSnapshot;
  estimate: TimeEstimate;
  day: DayOptions;
  today: string;
  days: number;
}): Promise<AnswerDay[]> {
  const out: AnswerDay[] = [];
  // Noon of the study day, so that learning steps stay on the same day.
  let at = noonOf(i.today, i.day);
  let schedule = i.start;
  const fixed = { ...i.snapshot, enableFuzz: false };
  for (let n = 0; n < MAX_ANSWERS; n += 1) {
    const offset = daysBetween(i.today, studyDay(at, i.day));
    if (offset >= i.days) break;
    let cost = n === 0 ? i.firstSeconds : i.estimate.reviewSeconds;
    if (schedule.state === 2) cost += (1 - i.snapshot.desiredRetention) * i.estimate.reviewSeconds;
    const last = out.at(-1);
    if (last?.offset === offset) last.seconds += cost;
    else out.push({ offset, seconds: cost });
    schedule = await applyReview({
      cardId: '00000000-0000-0000-0000-000000000000',
      before: schedule,
      grade: 3,
      at,
      snapshot: fixed,
    });
    const next = Math.max(Date.parse(schedule.due), Date.parse(at) + 60_000);
    at = new Date(next).toISOString();
  }
  return out;
}

export const noonOf = (date: string, day: DayOptions): IsoDateTime =>
  new Date(Date.parse(studyDayStart(date, day)) + DAY_MS / 2).toISOString();

async function footprint(
  snapshot: SchedulerSnapshot,
  estimate: TimeEstimate,
  day: DayOptions,
  today: string,
  days: number,
): Promise<Footprint> {
  const seconds = new Array<number>(days).fill(0);
  const answers = await answerDays({
    start: initialSchedule(),
    firstSeconds: estimate.newSeconds,
    snapshot,
    estimate,
    day,
    today,
    days,
  });
  for (const a of answers) seconds[a.offset] = a.seconds;
  return { seconds };
}

/** New cards per deck on one day; a parent's limit caps what its subtree may take together. */
export function takeNewCards(decks: readonly LoadDeck[], left: Map<Id, number>): Map<Id, number> {
  const ids = new Set(decks.map((d) => d.id));
  const children = new Map<Id | null, LoadDeck[]>();
  for (const d of decks) {
    const parent = d.parentId !== null && ids.has(d.parentId) ? d.parentId : null;
    const list = children.get(parent);
    if (list) list.push(d);
    else children.set(parent, [d]);
  }
  const taken = new Map<Id, number>();
  const visit = (deck: LoadDeck, allowance: number): number => {
    const limit = Math.min(allowance, deck.newPerDay);
    const own = Math.min(limit, left.get(deck.id) ?? 0);
    let used = own;
    if (own > 0) {
      taken.set(deck.id, own);
      left.set(deck.id, (left.get(deck.id) ?? 0) - own);
    }
    for (const child of children.get(deck.id) ?? []) used += visit(child, limit - used);
    return used;
  };
  for (const root of children.get(null) ?? []) visit(root, Number.POSITIVE_INFINITY);
  return taken;
}

export async function forecastLoad(i: LoadInput): Promise<DayLoad[]> {
  const days = i.days ?? LOAD_DAYS;
  const today = studyDay(i.now, i.day);
  const due = new Array<number>(days).fill(0);
  const fresh = new Array<number>(days).fill(0);
  const counts = new Array<number>(days).fill(0);
  const retention = new Map(i.decks.map((d) => [d.id, d.snapshot.desiredRetention]));

  for (const card of i.cards) {
    if (card.schedule.state === 0) continue;
    const offset = Math.max(0, daysBetween(today, studyDay(card.schedule.due, i.day)));
    if (offset >= days) continue;
    const forgotten = 1 - (retention.get(card.deckId) ?? 0.9);
    due[offset] = (due[offset] ?? 0) + i.estimate.reviewSeconds * (1 + forgotten);
  }

  const footprints = new Map<string, Footprint>();
  const left = new Map(i.decks.map((d) => [d.id, d.newCards]));
  for (let n = 0; n < days; n += 1) {
    const taken = takeNewCards(i.decks, left);
    for (const deck of i.decks) {
      const count = taken.get(deck.id);
      if (!count) continue;
      counts[n] = (counts[n] ?? 0) + count;
      const key = JSON.stringify([deck.snapshot.desiredRetention, deck.snapshot.learningSteps]);
      let print = footprints.get(key);
      if (!print) {
        print = await footprint(deck.snapshot, i.estimate, i.day, today, days);
        footprints.set(key, print);
      }
      for (let offset = 0; n + offset < days; offset += 1) {
        fresh[n + offset] = (fresh[n + offset] ?? 0) + count * (print.seconds[offset] ?? 0);
      }
    }
  }

  return due.map((seconds, n) => ({
    day: shiftDay(today, n),
    dueMinutes: seconds / 60,
    newMinutes: (fresh[n] ?? 0) / 60,
    newCards: counts[n] ?? 0,
  }));
}

export interface LoadSummary {
  /** Mean minutes per day over the whole window. */
  meanMinutes: number;
  /** True only with a budget: the mean load of the budgeted days exceeds their mean budget. */
  overBudget: boolean;
}

/**
 * Compares the forecast with the day budgets. `budgets[n]` belongs to `loads[n]`, `null` = no limit.
 * A warning needs a general budget: at least half of the days have one, so a single planned
 * day off does not count as "over budget". Days with a budget of 0 lower the mean budget.
 */
export function summarizeLoad(
  loads: readonly DayLoad[],
  budgets: readonly (number | null)[],
): LoadSummary {
  let total = 0;
  let budgetedLoad = 0;
  let budget = 0;
  let budgeted = 0;
  loads.forEach((l, n) => {
    const minutes = l.dueMinutes + l.newMinutes;
    total += minutes;
    const limit = budgets[n] ?? null;
    if (limit === null) return;
    budgeted += 1;
    budget += limit;
    budgetedLoad += minutes;
  });
  return {
    meanMinutes: loads.length === 0 ? 0 : total / loads.length,
    overBudget: budgeted > 0 && budgeted * 2 >= loads.length && budgetedLoad > budget,
  };
}
