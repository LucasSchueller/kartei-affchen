import {
  archivedDeckIds,
  type Card,
  type DayPlan,
  type Id,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import {
  effectiveLogs,
  estimateSeconds,
  MAX_ANSWER_SECONDS,
  studyDay,
  studyDayStart,
  type DayOptions,
  type TimeEstimate,
} from '@kartei/scheduler';
import { dayOptionsOf, loadStudyContext, type StudyContext } from '@kartei/session';
import { dayKindViews, toBudgetKinds } from './dayKinds';
import type { TFunction } from 'i18next';
import type { DayKindInput } from '@kartei/scheduler';

const ESTIMATE_DAYS = 30;

/** Everything the planning functions need, read once from the local store. */
export interface PlanningContext {
  study: StudyContext;
  day: DayOptions;
  today: string;
  now: Date;
  dayPlans: DayPlan[];
  dayKinds: DayKindInput[];
  defaultDailyMinutes: number | null;
  estimate: TimeEstimate;
  /** Logs of the last 30 days (the estimate base); today's logs are among them. */
  recentLogs: ReviewLog[];
}

export async function loadPlanningContext(
  store: KarteiStore,
  now: Date,
  t: TFunction,
): Promise<PlanningContext> {
  const study = await loadStudyContext(store, now);
  const day = dayOptionsOf(study);
  const today = studyDay(study.now, day);
  const since = new Date(now.getTime() - ESTIMATE_DAYS * 86_400_000).toISOString();
  const [dayPlans, recentLogs] = await Promise.all([
    store.dayPlans.list(),
    store.reviews.listSince(since),
  ]);
  return {
    study,
    day,
    today,
    now,
    dayPlans,
    dayKinds: toBudgetKinds(dayKindViews(study.user, t)),
    defaultDailyMinutes: study.user.defaultDailyMinutes ?? null,
    estimate: estimateSeconds(recentLogs, study.now),
    recentLogs,
  };
}

/** Seconds learned on the study day (undone ratings do not count, one answer counts 60 s at most). */
export function learnedSecondsOn(
  logs: readonly ReviewLog[],
  date: string,
  day: DayOptions,
): number {
  const from = Date.parse(studyDayStart(date, day));
  let sum = 0;
  for (const l of effectiveLogs(logs)) {
    if (Date.parse(l.at) < from || studyDay(l.at, day) !== date) continue;
    sum += Math.min(l.durationMs / 1000, MAX_ANSWER_SECONDS);
  }
  return sum;
}

/** Cards that take part in planning: not suspended and not in an archived deck. */
export const planningCards = (c: PlanningContext): Card[] => {
  const archived = archivedDeckIds(c.study.decks);
  const gone = new Set(c.study.notes.filter((n) => archived.has(n.deckId)).map((n) => n.id));
  return c.study.cards.filter((card) => !card.suspended && !gone.has(card.noteId));
};

export type { Id };
