import {
  archivedDeckIds,
  buildDeckTree,
  compareByPosition,
  descendantIds,
  type Exam,
  type Id,
  type KarteiStore,
} from '@kartei/core';
import {
  examPlanForToday,
  examReadiness,
  inExamScope,
  type ExamCard,
  type ExamPlan,
  type ExamReadiness,
} from '@kartei/scheduler';
import { settingsOf } from '@kartei/session';
import type { TFunction } from 'i18next';
import { loadPlanningContext, type PlanningContext } from '../planning/context';

const DEFAULT_NEW_PER_DAY = 20;

/** Decks of an exam including their sub-decks, without archived ones. */
export function examDeckIds(exam: Exam, ctx: PlanningContext): Set<Id> {
  const tree = buildDeckTree(ctx.study.decks);
  const ids = new Set<Id>();
  const archived = archivedDeckIds(ctx.study.decks);
  for (const id of exam.scope.deckIds) {
    for (const d of descendantIds(tree, id)) if (!archived.has(d)) ids.add(d);
  }
  return ids;
}

/** Cards of an exam in the order new cards are introduced (deck order, then card position). */
export function examCards(exam: Exam, ctx: PlanningContext): { cards: ExamCard[]; deckIds: Id[] } {
  const decks = examDeckIds(exam, ctx);
  const tags = exam.scope.tags ?? [];
  const notes = ctx.study.notes.filter((n) => inExamScope(n, decks, tags));
  const noteIds = new Set(notes.map((n) => n.id));
  const cards = ctx.study.cards
    .filter((c) => noteIds.has(c.noteId))
    .sort(compareByPosition)
    .map((c): ExamCard => ({ id: c.id, schedule: c.schedule, suspended: c.suspended }));
  return { cards, deckIds: [...new Set(notes.map((n) => n.deckId))] };
}

export interface ExamOverview {
  exam: Exam;
  readiness: ExamReadiness;
  plan: ExamPlan;
  /** Deck a session of this exam is started from; null when nothing of the scope exists. */
  rootDeckId: Id | null;
  /** Days until the exam (0 = today, negative = past). */
  daysToExam: number;
}

export function overviewOf(exam: Exam, ctx: PlanningContext): ExamOverview {
  const { cards, deckIds } = examCards(exam, ctx);
  const settings = settingsOf(ctx.study);
  const newPerDay = deckIds.reduce((max, id) => Math.max(max, settings.get(id)?.newPerDay ?? 0), 0);
  const plan = examPlanForToday({
    exam: {
      date: exam.date,
      targetRetention: exam.targetRetention,
      ...(exam.shortTerm !== undefined ? { shortTerm: exam.shortTerm } : {}),
    },
    cards,
    now: ctx.study.now,
    day: ctx.day,
    newPerDay: newPerDay > 0 ? newPerDay : DEFAULT_NEW_PER_DAY,
    dayPlans: ctx.dayPlans,
    dayKinds: ctx.dayKinds,
    defaultDailyMinutes: ctx.defaultDailyMinutes,
    estimate: ctx.estimate,
  });
  const archived = archivedDeckIds(ctx.study.decks);
  const known = new Set(ctx.study.decks.filter((d) => !archived.has(d.id)).map((d) => d.id));
  const rootDeckId = exam.scope.deckIds.find((id) => known.has(id)) ?? deckIds[0] ?? null;
  return {
    exam,
    readiness: examReadiness(cards, exam.date, ctx.day),
    plan,
    rootDeckId,
    daysToExam: plan.daysToExam,
  };
}

export async function loadExamOverviews(
  store: KarteiStore,
  t: TFunction,
  now: Date = new Date(),
): Promise<{ today: string; overviews: ExamOverview[]; ctx: PlanningContext }> {
  const [ctx, exams] = await Promise.all([loadPlanningContext(store, now, t), store.exams.list()]);
  const overviews = exams
    .map((e) => overviewOf(e, ctx))
    .sort(
      (a, b) => a.exam.date.localeCompare(b.exam.date) || a.exam.name.localeCompare(b.exam.name),
    );
  return { today: ctx.today, overviews, ctx };
}

/** The session list of an exam (due, refresh and planned new cards); empty if the exam is gone. */
export async function examSessionIds(
  store: KarteiStore,
  examId: Id,
  t: TFunction,
  now: Date = new Date(),
): Promise<Id[]> {
  const exam = await store.exams.get(examId);
  if (!exam || exam.deletedAt) return [];
  return overviewOf(exam, await loadPlanningContext(store, now, t)).plan.sessionIds;
}
