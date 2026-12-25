import { useCallback, useRef, useState } from 'react';
import { cardRefFor, parseFields, type CardRef, type CardTypeDefinition } from '@kartei/card-types';
import { newId, type Id, type KarteiStore, type PresetSettings } from '@kartei/core';
import {
  buildMockExamLogs,
  createRng,
  dayOptionsOf,
  drawMockExam,
  evaluateMockExam,
  mockExamPool,
  newSeed,
  settingsOf,
  writeMockExamLogs,
  type MockLog,
  type MockResult,
  type MockScope,
  type StudyContext,
} from '@kartei/session';
import { cardTypeRegistry } from '../card-types/registry';
import { logActionError } from '../errors/logAction';
import { useStore } from '../store/StoreProvider';
import { MOCK_KINDS, type MockKind, type MockResponse } from './mockKinds';
import { saveMockList } from './mockList';

export interface MockQuestion {
  cardId: Id;
  deckId: Id;
  deckName: string;
  typeId: string;
  def: CardTypeDefinition<unknown>;
  kind: MockKind;
  fields: unknown;
  ref: CardRef;
  settings: PresetSettings;
  /** Fixed at the start: offered order, and the log written for this question. */
  seed: number;
  logId: Id;
}

export interface MockExam {
  id: Id;
  questions: readonly MockQuestion[];
  startedAt: number;
  limitMinutes: number | null;
  counts: boolean;
  day: ReturnType<typeof dayOptionsOf>;
}

export interface MockSetup {
  scope: MockScope;
  types: ReadonlySet<string>;
  count: number;
  limitMinutes: number | null;
  counts: boolean;
}

export type SaveState = 'saving' | 'saved' | 'failed';
export type MockPhase = 'setup' | 'run' | 'assess' | 'result';

/** Draws the questions from the loaded context; cards that cannot be shown are left out. */
export function drawQuestions(
  ctx: StudyContext,
  setup: MockSetup,
  random: () => number = Math.random,
): MockQuestion[] {
  const cards = new Map(ctx.cards.map((c) => [c.id, c]));
  const notes = new Map(ctx.notes.map((n) => [n.id, n]));
  const decks = new Map(ctx.decks.map((d) => [d.id, d]));
  const settings = settingsOf(ctx);
  const usable = mockExamPool(ctx, setup.scope, setup.types).flatMap((c) => {
    const card = cards.get(c.cardId)!;
    const note = notes.get(c.noteId)!;
    const def = cardTypeRegistry.get(note.type);
    const kind = MOCK_KINDS.get(note.type);
    const own = settings.get(c.deckId);
    if (!def?.grade || !kind || !own) return [];
    try {
      const fields = parseFields(def, note.fields, note.typeVersion);
      const ref = cardRefFor(def, fields, card.ordinal);
      if (!ref) return [];
      return [
        {
          cardId: c.cardId,
          deckId: c.deckId,
          deckName: decks.get(c.deckId)?.name ?? '',
          typeId: note.type,
          def,
          kind,
          fields,
          ref,
          settings: own,
        },
      ];
    } catch (err) {
      logActionError('exams', err);
      return [];
    }
  });
  return drawMockExam(usable, setup.count, createRng(newSeed(random))).map((q) => ({
    ...q,
    seed: newSeed(random),
    logId: newId(),
  }));
}

interface Run {
  exam: MockExam;
  answers: Record<Id, MockResponse>;
  durations: Map<Id, number>;
  shownAt: number;
  index: number;
  submitted: boolean;
  logs: MockLog[] | null;
  finishedAt: string;
  done: Set<Id>;
}

/** Keeps the running exam and writes the logs once, at the end. */
export function useMockExam() {
  const store: KarteiStore = useStore();
  const run = useRef<Run | null>(null);
  const [phase, setPhase] = useState<MockPhase>('setup');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<Id, MockResponse>>({});
  const [self, setSelf] = useState<Record<Id, boolean>>({});
  const [result, setResult] = useState<MockResult | null>(null);
  const [save, setSave] = useState<SaveState>('saving');

  const start = useCallback((exam: MockExam) => {
    run.current = {
      exam,
      answers: {},
      durations: new Map(),
      shownAt: Date.now(),
      index: 0,
      submitted: false,
      logs: null,
      finishedAt: '',
      done: new Set(),
    };
    setIndex(0);
    setAnswers({});
    setSelf({});
    setResult(null);
    setPhase('run');
  }, []);

  /** Adds the time the shown question was open. */
  function clockQuestion(r: Run): void {
    const id = r.exam.questions[r.index]?.cardId;
    const now = Date.now();
    if (id !== undefined) r.durations.set(id, (r.durations.get(id) ?? 0) + now - r.shownAt);
    r.shownAt = now;
  }

  const goTo = useCallback((next: number) => {
    const r = run.current;
    if (!r || next < 0 || next >= r.exam.questions.length) return;
    clockQuestion(r);
    r.index = next;
    setIndex(next);
  }, []);

  const answer = useCallback((cardId: Id, response: MockResponse) => {
    const r = run.current;
    if (!r || r.submitted) return;
    r.answers = { ...r.answers, [cardId]: response };
    setAnswers(r.answers);
  }, []);

  const persist = useCallback(
    async (r: Run, correct: ReadonlyMap<Id, boolean>) => {
      setSave('saving');
      try {
        r.logs ??= await buildMockExamLogs(
          store,
          // Unanswered questions say nothing about memory and are not logged.
          r.exam.questions
            .filter((q) => q.kind.answered(r.answers[q.cardId]))
            .map((q) => ({
              logId: q.logId,
              cardId: q.cardId,
              correct: correct.get(q.cardId) === true,
              durationMs: r.durations.get(q.cardId) ?? 0,
              // Typed text is never stored (ADR 0019 section 4).
              ...(q.kind.selfAssessed ? {} : { response: r.answers[q.cardId]! }),
              settings: q.settings,
            })),
          { examId: r.exam.id, at: r.finishedAt, counts: r.exam.counts, day: r.exam.day },
        );
        await writeMockExamLogs(store, r.logs, r.done);
        setSave('saved');
      } catch (err) {
        logActionError('exams', err);
        setSave('failed');
      }
    },
    [store],
  );

  const correctRef = useRef<ReadonlyMap<Id, boolean>>(new Map());

  /** Result and logs; `judged` holds the self-assessment. */
  const finish = useCallback(
    (judged: Readonly<Record<Id, boolean>>) => {
      const r = run.current;
      if (!r) return;
      const correct = new Map(
        r.exam.questions.map((q) => {
          const response = r.answers[q.cardId];
          const ok =
            q.kind.answered(response) &&
            (q.kind.selfAssessed
              ? judged[q.cardId] === true
              : q.def.grade!(q.fields, q.ref, response).correct);
          return [q.cardId, ok] as const;
        }),
      );
      correctRef.current = correct;
      const tallied = evaluateMockExam(
        r.exam.questions.map((q) => ({
          cardId: q.cardId,
          deckId: q.deckId,
          correct: correct.get(q.cardId) === true,
        })),
      );
      saveMockList(r.exam.id, tallied.wrongIds);
      setResult(tallied);
      setPhase('result');
      void persist(r, correct);
    },
    [persist],
  );

  const submit = useCallback(() => {
    const r = run.current;
    if (!r || r.submitted) return;
    r.submitted = true;
    clockQuestion(r);
    r.finishedAt = new Date().toISOString();
    const toJudge = r.exam.questions.some(
      (q) => q.kind.selfAssessed && q.kind.answered(r.answers[q.cardId]),
    );
    if (toJudge) setPhase('assess');
    else finish({});
  }, [finish]);

  const retrySave = useCallback(() => {
    if (run.current) void persist(run.current, correctRef.current);
  }, [persist]);

  const reset = useCallback(() => {
    run.current = null;
    setPhase('setup');
  }, []);

  return {
    phase,
    exam: run.current?.exam ?? null,
    index,
    answers,
    self,
    judge: (cardId: Id, known: boolean) => setSelf((s) => ({ ...s, [cardId]: known })),
    result,
    save,
    start,
    goTo,
    answer,
    submit,
    finish,
    retrySave,
    reset,
  };
}

export type MockExamState = ReturnType<typeof useMockExam>;
