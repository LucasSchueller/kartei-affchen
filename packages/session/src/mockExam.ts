/**
 * Mock exam (concept 4.9): random draw, result and review logs. Pure apart from the two functions
 * that take a store. The card types stay unknown here: the caller says which types take part.
 */
import {
  buildDeckTree,
  archivedDeckIds,
  descendantIds,
  type CardSchedule,
  type Id,
  type IsoDateTime,
  type KarteiStore,
  type PresetSettings,
  type ReviewLog,
} from '@kartei/core';
import {
  applyReview,
  inExamScope,
  recomputeSchedule,
  snapshotFromSettings,
  type DayOptions,
  type Grade,
} from '@kartei/scheduler';
import type { StudyContext } from './plan.js';
import { shuffle } from './rng.js';

/** Decks (with their sub-decks) and tags, as in the scope of an exam. */
export interface MockScope {
  deckIds: readonly Id[];
  tags?: readonly string[] | undefined;
}

export interface MockCandidate {
  cardId: Id;
  noteId: Id;
  deckId: Id;
}

/** Live cards of the scope with one of the given types; suspended and archived stay out. */
export function mockExamPool(
  c: StudyContext,
  scope: MockScope,
  cardTypes: ReadonlySet<string>,
): MockCandidate[] {
  const tree = buildDeckTree(c.decks);
  const archived = archivedDeckIds(c.decks);
  const decks = new Set<Id>();
  for (const id of scope.deckIds) for (const d of descendantIds(tree, id)) decks.add(d);
  const notes = new Map(
    c.notes
      .filter(
        (n) =>
          !n.deletedAt &&
          !archived.has(n.deckId) &&
          cardTypes.has(n.type) &&
          inExamScope(n, decks, scope.tags ?? []),
      )
      .map((n) => [n.id, n]),
  );
  return c.cards.flatMap((card) => {
    const note = notes.get(card.noteId);
    if (!note || card.deletedAt || card.suspended) return [];
    return [{ cardId: card.id, noteId: note.id, deckId: note.deckId }];
  });
}

/** `count` random entries in random order (all of them if the pool is smaller). */
export function drawMockExam<T>(pool: readonly T[], count: number, rng: () => number): T[] {
  return shuffle(pool, rng).slice(0, Math.max(0, Math.floor(count)));
}

/** Remaining time by the wall clock; null without a limit, never below 0. */
export function mockRemainingMs(
  startedAt: number,
  limitMinutes: number | null,
  now: number,
): number | null {
  if (limitMinutes === null) return null;
  return Math.max(0, startedAt + limitMinutes * 60_000 - now);
}

export interface MockAnswer {
  cardId: Id;
  deckId: Id;
  correct: boolean;
}

export interface MockTally {
  total: number;
  correct: number;
  /** Whole percent; 0 for an empty tally. */
  percent: number;
}

export interface MockResult extends MockTally {
  byDeck: readonly (MockTally & { deckId: Id })[];
  wrongIds: readonly Id[];
}

function tally(total: number, correct: number): MockTally {
  return { total, correct, percent: total === 0 ? 0 : Math.round((correct / total) * 100) };
}

export function evaluateMockExam(answers: readonly MockAnswer[]): MockResult {
  const decks = new Map<Id, { total: number; correct: number }>();
  const wrongIds: Id[] = [];
  let correct = 0;
  for (const a of answers) {
    const d = decks.get(a.deckId) ?? { total: 0, correct: 0 };
    d.total += 1;
    if (a.correct) {
      d.correct += 1;
      correct += 1;
    } else wrongIds.push(a.cardId);
    decks.set(a.deckId, d);
  }
  return {
    ...tally(answers.length, correct),
    byDeck: [...decks].map(([deckId, d]) => ({ deckId, ...tally(d.total, d.correct) })),
    wrongIds,
  };
}

/** One answered question to be logged. `logId` is fixed once, so a retry cannot duplicate. */
export interface MockLogInput {
  logId: Id;
  cardId: Id;
  correct: boolean;
  durationMs: number;
  response?: Readonly<Record<string, unknown>>;
  settings: PresetSettings;
}

export interface MockLogOptions {
  examId: Id;
  at: IsoDateTime;
  counts: boolean;
  day: DayOptions;
}

export interface MockLog {
  log: ReviewLog;
  before: CardSchedule;
  after: CardSchedule;
}

/** Builds the logs with the same calculations as a session rating; cards gone meanwhile drop out. */
export async function buildMockExamLogs(
  store: KarteiStore,
  inputs: readonly MockLogInput[],
  o: MockLogOptions,
): Promise<MockLog[]> {
  const deviceId = await store.settings.getDeviceId();
  const out: MockLog[] = [];
  for (const input of inputs) {
    const card = await store.cards.get(input.cardId);
    if (!card) continue;
    const grade: Grade = input.correct ? 3 : 1;
    const before = card.schedule;
    const snapshot = snapshotFromSettings(input.settings, null, o.day);
    const after = o.counts
      ? await applyReview({ cardId: card.id, before, grade, at: o.at, snapshot })
      : before;
    out.push({
      before,
      after,
      log: {
        id: input.logId,
        cardId: card.id,
        at: o.at,
        rating: grade,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        mode: 'exam',
        countedForFsrs: o.counts,
        kind: 'review',
        sessionId: o.examId,
        answer: { scheme: 'binary', value: input.correct ? 2 : 1 },
        ...(input.response ? { response: { ...input.response } } : {}),
        fsrsBefore: before,
        fsrsAfter: after,
        scheduler: snapshot,
        deviceId,
      },
    });
  }
  return out;
}

/**
 * Writes the logs; `done` collects the finished ones, so a retry continues where it failed. A card
 * changed elsewhere ('stale') is recomputed from its logs, like in a session.
 */
export async function writeMockExamLogs(
  store: KarteiStore,
  logs: readonly MockLog[],
  done: Set<Id>,
): Promise<void> {
  for (const { log, before, after } of logs) {
    if (done.has(log.id)) continue;
    const r = await store.reviews.record(log, after, before);
    if (r === 'stale' && log.countedForFsrs) {
      const all = await store.reviews.listByCard(log.cardId);
      await store.cards.setSchedule(log.cardId, await recomputeSchedule(log.cardId, all));
    }
    done.add(log.id);
  }
}
