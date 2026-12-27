import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  archivedDeckIds,
  buildDeckTree,
  compareByPosition,
  descendantIds,
  type Card,
  type Exam,
  type Id,
} from '@kartei/core';
import {
  countToday,
  dayBudget,
  effectiveLogs,
  prepareStudyPlan,
  simulateStudyPlan,
  snapshotFromSettings,
  studyDay,
  type BudgetOf,
  type ExamOutlook,
  type PreparedStudyPlan,
  type StudyPlan,
} from '@kartei/scheduler';
import { settingsOf } from '@kartei/session';
import { CONSOLIDATED_STABILITY_DAYS } from '@kartei/stats';
import { logActionError } from '../errors/logAction';
import { examCards } from '../exams/examData';
import { useLive } from '../store/useLive';
import {
  loadPlanningContext,
  learnedSecondsOn,
  planningCards,
  type PlanningContext,
} from './context';

/** One topic of an exam: a deck with everything below it, or the cards that only a tag brings in. */
export interface PlanTopic {
  /** `null` for cards outside of the listed decks. */
  deckId: Id | null;
  total: number;
  learned: number;
  consolidated: number;
}

export interface PlanExam {
  exam: Exam;
  outlook: ExamOutlook;
  topics: PlanTopic[];
}

export interface PlanData {
  today: string;
  prepared: PreparedStudyPlan;
  budgetOf: BudgetOf;
  plan: StudyPlan;
  exams: PlanExam[];
  hasCards: boolean;
  deckNames: ReadonlyMap<Id, string>;
}

/** Topics of an exam: its decks, or the sub-decks when it covers just one deck that has some. */
function topicsOf(exam: Exam, cards: readonly Card[], ctx: PlanningContext): PlanTopic[] {
  const { decks } = ctx.study;
  const archived = archivedDeckIds(decks);
  const tree = buildDeckTree(decks);
  const known = new Set(decks.filter((d) => !archived.has(d.id)).map((d) => d.id));
  let roots = exam.scope.deckIds.filter((id) => known.has(id));
  if (roots.length === 1) {
    const children = decks
      .filter((d) => d.parentId === roots[0] && known.has(d.id))
      .sort(compareByPosition);
    if (children.length > 0) roots = children.map((d) => d.id);
  }
  const topicOfDeck = new Map<Id, Id>();
  for (const root of roots) {
    for (const id of descendantIds(tree, root)) if (!topicOfDeck.has(id)) topicOfDeck.set(id, root);
  }
  const deckOfNote = new Map(ctx.study.notes.map((n) => [n.id, n.deckId]));
  const topics = new Map<Id | null, PlanTopic>(
    [...roots, null].map((deckId) => [deckId, { deckId, total: 0, learned: 0, consolidated: 0 }]),
  );
  for (const card of cards) {
    const deckId = deckOfNote.get(card.noteId);
    const topic = topics.get((deckId && topicOfDeck.get(deckId)) ?? null)!;
    topic.total += 1;
    if (card.schedule.state !== 0) topic.learned += 1;
    if (card.schedule.state === 2 && card.schedule.stability >= CONSOLIDATED_STABILITY_DAYS) {
      topic.consolidated += 1;
    }
  }
  return [...topics.values()].filter((topic) => topic.total > 0);
}

/** Builds the plan from the local data (ADR 0034). Nothing is written. */
export async function buildStudyPlan(ctx: PlanningContext, allExams: Exam[]): Promise<PlanData> {
  const { study } = ctx;
  const settings = settingsOf(study);
  const archived = archivedDeckIds(study.decks);
  const noteById = new Map(study.notes.map((n) => [n.id, n]));
  const cards = planningCards(ctx).sort(compareByPosition);

  const freshToday = new Set<Id>();
  for (const log of effectiveLogs(ctx.recentLogs)) {
    if (!log.countedForFsrs || log.fsrsBefore.state !== 0) continue;
    if (studyDay(log.at, ctx.day) === ctx.today) freshToday.add(log.cardId);
  }
  const deckOfCard = new Map(cards.map((c) => [c.id, noteById.get(c.noteId)?.deckId]));
  const today = [...countToday(ctx.recentLogs, (id) => deckOfCard.get(id), ctx.today, ctx.day)];

  const exams = allExams
    .filter((e) => e.date > ctx.today)
    .map((exam) => {
      const scope = examCards(exam, ctx);
      return { exam, ids: new Set(scope.cards.map((c) => c.id)), deckIds: scope.deckIds };
    });

  const prepared = await prepareStudyPlan({
    now: study.now,
    day: ctx.day,
    cards: cards.flatMap((card) => {
      const note = noteById.get(card.noteId);
      if (!note) return [];
      return [
        {
          deckId: note.deckId,
          schedule: card.schedule,
          examIds: exams.filter((e) => e.ids.has(card.id)).map((e) => e.exam.id),
          regular: settings.get(note.deckId)?.showTier.includes(note.tier) ?? false,
        },
      ];
    }),
    decks: study.decks.flatMap((deck) => {
      const own = settings.get(deck.id);
      if (!own || archived.has(deck.id)) return [];
      return [
        {
          id: deck.id,
          parentId: deck.parentId,
          newPerDay: own.newPerDay,
          reviewLimitPerDay: own.reviewLimitPerDay,
          snapshot: snapshotFromSettings(own, null, ctx.day),
        },
      ];
    }),
    exams: exams.map(({ exam, ids, deckIds }) => ({
      id: exam.id,
      date: exam.date,
      targetRetention: exam.targetRetention,
      ...(exam.shortTerm ? { shortTerm: true } : {}),
      newPerDay: deckIds.reduce((max, id) => Math.max(max, settings.get(id)?.newPerDay ?? 0), 0),
      takenToday: [...freshToday].filter((id) => ids.has(id)).length,
    })),
    estimate: ctx.estimate,
    takenToday: new Map(today.map(([id, count]) => [id, count.new])),
    reviewedToday: new Map(today.map(([id, count]) => [id, count.review])),
    learnedSecondsToday: learnedSecondsOn(ctx.recentLogs, ctx.today, ctx.day),
  });

  const budgets = new Map<string, number | null>();
  const budgetOf: BudgetOf = (date) => {
    let budget = budgets.get(date);
    if (budget === undefined) {
      budget = dayBudget(date, ctx.dayPlans, ctx.dayKinds, ctx.defaultDailyMinutes);
      budgets.set(date, budget);
    }
    return budget;
  };
  const plan = simulateStudyPlan(prepared, budgetOf);
  const byId = new Map(exams.map((e) => [e.exam.id, e]));
  return {
    today: ctx.today,
    prepared,
    budgetOf,
    plan,
    exams: plan.exams.map((outlook) => {
      const { exam, ids } = byId.get(outlook.id)!;
      const own = cards.filter((c) => ids.has(c.id));
      return { exam, outlook, topics: topicsOf(exam, own, ctx) };
    }),
    hasCards: cards.length > 0,
    deckNames: new Map(study.decks.map((d) => [d.id, d.name])),
  };
}

export type StudyPlanState =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: PlanData };

const currentHour = (): number => Math.floor(Date.now() / 3_600_000);

/** Live plan; like the load forecast it is calculated outside of the database query. */
export function useStudyPlan(): StudyPlanState {
  const { t } = useTranslation();
  // The app may stay open over night: look again every hour for the new study day.
  const [hour, setHour] = useState(currentHour);
  useEffect(() => {
    const id = window.setInterval(() => setHour(currentHour()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const live = useLive(
    async (s) => {
      const [ctx, exams] = await Promise.all([
        loadPlanningContext(s, new Date(), t),
        s.exams.list(),
      ]);
      return { ctx, exams };
    },
    [t],
    { refresh: hour },
  );
  const [state, setState] = useState<StudyPlanState>({ status: 'loading' });
  useEffect(() => {
    if (live.status === 'error') setState({ status: 'error' });
    if (live.status !== 'ready') return;
    let cancelled = false;
    buildStudyPlan(live.value.ctx, live.value.exams).then(
      (value) => {
        if (!cancelled) setState({ status: 'ready', value });
      },
      (err: unknown) => {
        if (cancelled) return;
        logActionError('planning', err);
        setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [live]);
  return state;
}
