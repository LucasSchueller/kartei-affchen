import type { Card, DayPlan } from '@kartei/core';
import {
  adjustedNewLimit,
  countToday,
  dayBudget,
  preworkSuggestion,
  studyDay,
  type PreworkSuggestion,
} from '@kartei/scheduler';
import { buildQueue, settingsOf } from '@kartei/session';
import { buildDeckTree, descendantIds, type Id } from '@kartei/core';
import { learnedSecondsOn, type PlanningContext } from './context';

export interface TodayBudget {
  /** Minutes for today; null = no limit. */
  minutes: number | null;
  /** Kind of today in the duty plan, if one is set. */
  kindKey: string | null;
  learnedSeconds: number;
}

export function todayBudget(c: PlanningContext): TodayBudget {
  const plan = resolvePlan(c.dayPlans, c.today);
  return {
    minutes: dayBudget(c.today, c.dayPlans, c.dayKinds, c.defaultDailyMinutes),
    kindKey: plan?.kind ?? null,
    learnedSeconds: learnedSecondsOn(c.recentLogs, c.today, c.day),
  };
}

/** The live plan of a date (newest `updatedAt`; the store already resolves duplicates). */
export function resolvePlan(plans: readonly DayPlan[], date: string): DayPlan | undefined {
  let best: DayPlan | undefined;
  for (const p of plans) {
    if (p.date !== date || p.deletedAt) continue;
    if (!best || Date.parse(p.updatedAt) > Date.parse(best.updatedAt)) best = p;
  }
  return best;
}

/**
 * New cards that may still be added to a session of `rootDeckId` today (ADR 0019 section 5):
 * what the free budget allows after the due reviews. `null` = the budget sets no limit.
 */
export function newCardsAllowedToday(
  c: PlanningContext,
  rootDeckId: Id,
): { limit: number; resolvedNewPerDay: number } | null {
  const budget = dayBudget(c.today, c.dayPlans, c.dayKinds, c.defaultDailyMinutes);
  if (budget === null) return null;
  const root = settingsOf(c.study).get(rootDeckId);
  if (!root) return null;
  const queue = buildQueue(rootDeckId, c.study, root.showTier);
  const freeMinutes = Math.max(0, budget - learnedSecondsOn(c.recentLogs, c.today, c.day) / 60);
  const more = adjustedNewLimit({
    newPerDay: Number.POSITIVE_INFINITY,
    budgetMinutes: freeMinutes,
    dueReviews: queue.learning.length + queue.review.length,
    estimate: c.estimate,
  });
  // The daily limit counts new cards already taken today, so the total is "taken + still allowed".
  const subtree = new Set(descendantIds(buildDeckTree(c.study.decks), rootDeckId));
  const noteDeck = new Map(c.study.notes.map((n) => [n.id, n.deckId]));
  const cardDeck = new Map(c.study.cards.map((card) => [card.id, noteDeck.get(card.noteId)]));
  const counts = countToday(c.recentLogs, (id) => cardDeck.get(id), c.today, c.day);
  let taken = 0;
  for (const [deckId, n] of counts) if (subtree.has(deckId)) taken += n.new;
  return { limit: taken + more, resolvedNewPerDay: root.newPerDay };
}

export interface Prework {
  suggestion: PreworkSuggestion;
  cardIds: Id[];
}

/** Prework for the next days with a tight budget (ADR 0019 section 5); null when not needed. */
export function preworkFor(c: PlanningContext): Prework | null {
  const learning = c.study.cards.filter((card) => !card.suspended && card.schedule.state !== 0);
  const dueDay = (card: Card): string => studyDay(card.schedule.due, c.day);
  const suggestion = preworkSuggestion({
    today: c.today,
    dueDays: learning.map(dueDay),
    dayPlans: c.dayPlans,
    dayKinds: c.dayKinds,
    defaultDailyMinutes: c.defaultDailyMinutes,
    estimate: c.estimate,
    learnedSecondsToday: learnedSecondsOn(c.recentLogs, c.today, c.day),
  });
  if (!suggestion || suggestion.maxCards <= 0) return null;
  const cardIds = learning
    .filter((card) => dueDay(card) === suggestion.forDate)
    .sort((a, b) => Date.parse(a.schedule.due) - Date.parse(b.schedule.due))
    .slice(0, suggestion.maxCards)
    .map((card) => card.id);
  return cardIds.length > 0 ? { suggestion, cardIds } : null;
}
