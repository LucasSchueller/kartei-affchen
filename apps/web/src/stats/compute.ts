import {
  archivedDeckIds,
  buildDeckTree,
  descendantIds,
  type Card,
  type Deck,
  type Exam,
  type Id,
  type Note,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import {
  examReadiness,
  inExamScope,
  shiftDay,
  studyDay,
  studyDayStart,
  type ExamReadiness,
} from '@kartei/scheduler';
import {
  forecast,
  heatmap,
  progress,
  repsPerDay,
  retention,
  weakestCards,
  weakestFields,
  HEATMAP_DAYS,
  type DayActivity,
  type DayBreakdown,
  type DeckProgress,
  type Retention,
  type StatCard,
  type StatsContext,
  type WeakCard,
  type WeakField,
} from '@kartei/stats';

/** Everything the statistics page reads, in one consistent snapshot. */
export interface StatsData {
  now: string;
  timezone: string;
  dayStartHour: number;
  decks: Deck[];
  notes: Note[];
  cards: Card[];
  logs: ReviewLog[];
  exams: Exam[];
}

/**
 * Reads the snapshot over the repositories. Logs come from the `at` index, limited to the
 * heatmap window (365 study days). Keep it a plain await chain: it runs inside `live` queries.
 */
export async function loadStatsData(store: KarteiStore, now: Date): Promise<StatsData> {
  const [decks, user, exams] = await Promise.all([
    store.decks.list(),
    store.settings.getUser(),
    store.exams.list(),
  ]);
  const timezone = user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = { timezone, dayStartHour: user.dayStartHour };
  const nowIso = now.toISOString();
  const since = studyDayStart(shiftDay(studyDay(nowIso, day), -(HEATMAP_DAYS - 1)), day);
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  const [cards, logs] = await Promise.all([
    store.cards.listByNotes(notes.map((n) => n.id)),
    store.reviews.listSince(since),
  ]);
  return { now: nowIso, ...day, decks, notes, cards, logs, exams };
}

export interface ExamRow {
  exam: Exam;
  readiness: ExamReadiness;
}

export interface Stats {
  ctx: StatsContext;
  hasLogs: boolean;
  heatmap: DayActivity[];
  perDay: DayBreakdown[];
  retention: { overall: Retention; byDeck: Map<Id, Retention> };
  forecast: { day: string; due: number }[];
  progress: Map<Id, DeckProgress>;
  weakCards: WeakCard[];
  weakFields: WeakField[];
  exams: ExamRow[];
  /** Card id (lower case) to its note, for names and links. */
  noteOfCard: Map<string, Note>;
  deckNames: Map<Id, string>;
}

/** Pure: runs the statistic functions once per snapshot. */
export function computeStats(data: StatsData): Stats {
  const ctx: StatsContext = {
    now: data.now,
    timezone: data.timezone,
    dayStartHour: data.dayStartHour,
  };
  const noteById = new Map(data.notes.map((n) => [n.id, n]));
  const statCards: StatCard[] = [];
  const cardsOfNote = new Map<Id, StatCard[]>();
  const noteOfCard = new Map<string, Note>();
  for (const c of data.cards) {
    const note = noteById.get(c.noteId);
    if (!note) continue;
    noteOfCard.set(c.id.toLowerCase(), note);
    const stat: StatCard = {
      id: c.id,
      schedule: c.schedule,
      suspended: c.suspended,
      subItems: c.subItems,
      deckId: note.deckId,
      tier: note.tier,
    };
    statCards.push(stat);
    const list = cardsOfNote.get(note.id);
    if (list) list.push(stat);
    else cardsOfNote.set(note.id, [stat]);
  }
  const deckOfCard = (id: Id) => noteOfCard.get(id.toLowerCase())?.deckId;
  // Archived decks count for the past (heatmap, retention), not for what lies ahead.
  const archived = archivedDeckIds(data.decks);
  const activeCards = statCards.filter((c) => !archived.has(c.deckId));

  const tree = buildDeckTree(data.decks);
  const exams = data.exams.map((exam) => {
    const deckIds = exam.scope.deckIds.flatMap((id) => descendantIds(tree, id));
    const cards = data.notes
      .filter((n) => !archived.has(n.deckId) && inExamScope(n, deckIds, exam.scope.tags ?? []))
      .flatMap((n) => cardsOfNote.get(n.id) ?? []);
    return {
      exam,
      readiness: examReadiness(cards, exam.date, {
        timezone: data.timezone,
        dayStartHour: data.dayStartHour,
      }),
    };
  });

  return {
    ctx,
    hasLogs: data.logs.length > 0,
    heatmap: heatmap(data.logs, ctx),
    perDay: repsPerDay(data.logs, ctx),
    retention: retention(data.logs, ctx, deckOfCard),
    forecast: forecast(activeCards, ctx),
    progress: progress(activeCards),
    weakCards: weakestCards(data.logs, activeCards, ctx),
    weakFields: weakestFields(activeCards),
    exams: exams.sort((a, b) => (a.exam.date < b.exam.date ? -1 : 1)),
    noteOfCard,
    deckNames: new Map(data.decks.map((d) => [d.id, d.name])),
  };
}
