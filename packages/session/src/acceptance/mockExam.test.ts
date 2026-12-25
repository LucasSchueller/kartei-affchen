import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { newId, type KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMockExamLogs,
  drawMockExam,
  evaluateMockExam,
  mockExamPool,
  mockRemainingMs,
  writeMockExamLogs,
  type MockLogInput,
} from '../mockExam.js';
import { loadStudyContext, settingsOf } from '../plan.js';
import { createRng } from '../rng.js';

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
});

async function note(deckId: string, type = 'basic', tags: string[] = []) {
  return store.notes.create(
    {
      deckId,
      type,
      typeVersion: 1,
      fields: { front: 'a', back: 'b' },
      tags,
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'fwd' }],
  );
}

describe('mockExamPool', () => {
  it('takes sub-decks and wanted types, without suspended cards and archived decks', async () => {
    const root = await store.decks.create({ parentId: null, name: 'Wurzel' });
    const sub = await store.decks.create({ parentId: root.id, name: 'Unter' });
    const old = await store.decks.create({ parentId: root.id, name: 'Alt' });
    const other = await store.decks.create({ parentId: null, name: 'Anderer' });
    const a = await note(root.id);
    const b = await note(sub.id);
    await note(sub.id, 'cloze');
    const suspended = await note(root.id);
    await store.cards.update(suspended.cards[0]!.id, { suspended: true });
    await note(old.id);
    await store.decks.update(old.id, { archived: true });
    const tagged = await note(other.id, 'basic', ['Herz']);
    await note(other.id);

    const ctx = await loadStudyContext(store, new Date());
    const ids = (scope: Parameters<typeof mockExamPool>[1]) =>
      mockExamPool(ctx, scope, new Set(['basic']))
        .map((c) => c.cardId)
        .sort();
    expect(ids({ deckIds: [root.id] })).toEqual([a.cards[0]!.id, b.cards[0]!.id].sort());
    expect(ids({ deckIds: [], tags: ['herz'] })).toEqual([tagged.cards[0]!.id]);
  });
});

describe('drawMockExam', () => {
  it('draws a random subset without repeats, deterministic with the same seed', () => {
    const pool = [1, 2, 3, 4, 5, 6, 7, 8];
    const first = drawMockExam(pool, 4, createRng(7));
    expect(first).toEqual(drawMockExam(pool, 4, createRng(7)));
    expect(new Set(first).size).toBe(4);
    expect(drawMockExam(pool, 99, createRng(1))).toHaveLength(8);
    expect(drawMockExam(pool, 4, createRng(8))).not.toEqual(first);
  });
});

describe('evaluation and time', () => {
  it('counts in total and per deck', () => {
    const r = evaluateMockExam([
      { cardId: '1', deckId: 'a', correct: true },
      { cardId: '2', deckId: 'a', correct: false },
      { cardId: '3', deckId: 'b', correct: true },
    ]);
    expect(r).toMatchObject({ total: 3, correct: 2, percent: 67, wrongIds: ['2'] });
    expect(r.byDeck).toEqual([
      { deckId: 'a', total: 2, correct: 1, percent: 50 },
      { deckId: 'b', total: 1, correct: 1, percent: 100 },
    ]);
    expect(evaluateMockExam([]).percent).toBe(0);
  });

  it('computes the remaining time from the clock', () => {
    expect(mockRemainingMs(1000, null, 5000)).toBeNull();
    expect(mockRemainingMs(1000, 2, 61_000)).toBe(60_000);
    expect(mockRemainingMs(1000, 2, 999_000)).toBe(0);
  });
});

describe('exam logs', () => {
  async function setup() {
    const deck = await store.decks.create({ parentId: null, name: 'D' });
    const one = await note(deck.id);
    const two = await note(deck.id);
    const ctx = await loadStudyContext(store, new Date());
    const settings = settingsOf(ctx).get(deck.id)!;
    const inputs: MockLogInput[] = [one, two].map((n, i) => ({
      logId: newId(),
      cardId: n.cards[0]!.id,
      correct: i === 0,
      durationMs: 1200,
      settings,
    }));
    return { inputs, cardId: one.cards[0]!.id };
  }
  const options = (counts: boolean) => ({
    examId: newId(),
    at: new Date().toISOString(),
    counts,
    day: { timezone: 'UTC', dayStartHour: 4 },
  });

  it('counted: mode exam, the schedule moves, a retry writes no duplicates', async () => {
    const { inputs, cardId } = await setup();
    const logs = await buildMockExamLogs(store, inputs, options(true));
    const original = store.reviews.record.bind(store.reviews);
    const record = vi.spyOn(store.reviews, 'record');
    record.mockImplementationOnce(original).mockRejectedValueOnce(new Error('disk'));
    const done = new Set<string>();
    await expect(writeMockExamLogs(store, logs, done)).rejects.toThrow('disk');
    record.mockImplementation(original);
    await writeMockExamLogs(store, logs, done);
    await writeMockExamLogs(store, logs, new Set());

    const stored = await store.reviews.listByCard(cardId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ mode: 'exam', countedForFsrs: true, rating: 3 });
    expect((await store.cards.get(cardId))!.schedule.status).not.toBe('new');
  });

  it('not counted: logs only, the schedule stays', async () => {
    const { inputs, cardId } = await setup();
    const before = (await store.cards.get(cardId))!.schedule;
    await writeMockExamLogs(
      store,
      await buildMockExamLogs(store, inputs, options(false)),
      new Set(),
    );
    expect((await store.reviews.listByCard(cardId))[0]).toMatchObject({ countedForFsrs: false });
    expect((await store.cards.get(cardId))!.schedule).toEqual(before);
  });

  it('recomputes the schedule when the card changed meanwhile', async () => {
    const { inputs, cardId } = await setup();
    const logs = await buildMockExamLogs(store, inputs.slice(0, 1), options(true));
    const elsewhere = { ...logs[0]!.before, due: '2030-01-01T00:00:00.000Z' };
    await store.cards.setSchedule(cardId, elsewhere);
    await writeMockExamLogs(store, logs, new Set());
    expect((await store.cards.get(cardId))!.schedule.due).toBe(logs[0]!.after.due);
  });
});
