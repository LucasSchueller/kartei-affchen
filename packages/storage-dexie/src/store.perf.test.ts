// Timing test: runs in the serial perf pass (`test:perf`), not in the parallel unit run.
import { Dexie } from 'dexie';
import { IDBFactory, IDBKeyRange as FakeKeyRange } from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cardIdFor,
  newId,
  type Card,
  type KarteiStore,
  type Note,
  type ReviewLog,
} from '@kartei/core';
import { DB_NAME, applyMigrations, openDexieStore, useIndexedDbGlobals } from './index.js';

let restoreGlobals: () => void;
beforeAll(() => {
  restoreGlobals = useIndexedDbGlobals(new IDBFactory(), FakeKeyRange);
});
afterAll(() => restoreGlobals());

const open = (idb = new IDBFactory()) =>
  openDexieStore({ indexedDB: idb, IDBKeyRange: FakeKeyRange });

const baseNote = (deckId: string) => ({
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front: 'f', back: 'b' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
});

describe('performance', () => {
  it('loads 5000 cards of a subtree in under one second', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(raw);
    const t = '2026-01-01T00:00:00.000Z';
    const deckId = newId();
    const decks = [deckId].map((id) => ({
      id,
      parentId: null,
      archived: false,
      name: 'Big',
      position: 'a0',
      presetId: null,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    }));
    const notes: Note[] = [];
    const cards: Card[] = [];
    for (let i = 0; i < 5000; i++) {
      const noteId = newId();
      notes.push({ ...baseNote(deckId), id: noteId, createdAt: t, updatedAt: t, deletedAt: null });
      cards.push({
        id: cardIdFor(noteId, 'fwd'),
        noteId,
        ordinal: 1,
        position: 'a0',
        schedule: {
          due: t,
          lastReview: null,
          stability: 0,
          difficulty: 0,
          state: 0,
          status: 'new',
          reps: 0,
          lapses: 0,
          scheduledDays: 0,
          learningStep: 0,
        },
        suspended: false,
        createdAt: t,
        updatedAt: t,
        deletedAt: null,
      });
    }
    await raw.table('decks').bulkAdd(decks);
    await raw.table('notes').bulkAdd(notes);
    await raw.table('cards').bulkAdd(cards);
    raw.close();

    const store: KarteiStore = await open(idb);
    const start = performance.now();
    const loadedNotes = await store.notes.listByDecks([deckId]);
    const loadedCards = await store.cards.listByNotes(loadedNotes.map((n) => n.id));
    const elapsed = performance.now() - start;
    expect(loadedCards).toHaveLength(5000);
    expect(elapsed).toBeLessThan(1000);
    store.close();
  }, 30_000);

  it('imports 1000 notes, 3000 cards and 50000 logs in blocks of 100 notes in under 30 s, and again idempotently', async () => {
    const store = await open();
    const t = '2026-01-01T00:00:00.000Z';
    const schedule = {
      due: t,
      lastReview: null,
      stability: 0,
      difficulty: 0,
      state: 0,
      status: 'new' as const,
      reps: 0,
      lapses: 0,
      scheduledDays: 0,
      learningStep: 0,
    };
    const deck = {
      id: newId(),
      parentId: null,
      name: 'Big',
      position: 'a0',
      presetId: null,
      archived: false,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    };
    const scheduler = {
      model: 'FSRS-6' as const,
      adapter: 1 as const,
      desiredRetention: 0.9,
      learningSteps: [],
      relearningSteps: [],
      maximumInterval: 36500,
      enableFuzz: false,
      weightsId: null,
    };
    const deviceId = newId();
    const blocks: Parameters<KarteiStore['importWriter']['commit']>[0][] = [];
    for (let b = 0; b < 10; b++) {
      const notes: Note[] = [];
      const cards: Card[] = [];
      const logs: ReviewLog[] = [];
      for (let i = 0; i < 100; i++) {
        const noteId = newId();
        notes.push({
          ...baseNote(deck.id),
          id: noteId,
          externalId: `n-${b}-${i}`,
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        });
        for (const key of ['a', 'b', 'c']) {
          const id = cardIdFor(noteId, key);
          cards.push({
            id,
            noteId,
            ordinal: 1,
            position: 'a0',
            schedule,
            suspended: false,
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          for (let k = 0; k < 17; k++) {
            logs.push({
              id: newId(),
              cardId: id,
              at: new Date(Date.UTC(2026, 0, 1, 0, 0, logs.length)).toISOString(),
              rating: 3,
              durationMs: 0,
              mode: 'scheduled',
              countedForFsrs: true,
              kind: 'review',
              fsrsBefore: schedule,
              fsrsAfter: schedule,
              scheduler,
              deviceId,
            });
          }
        }
      }
      blocks.push({ ...(b === 0 ? { decks: [deck] } : {}), notes, cards, logs });
    }
    const start = performance.now();
    let added = 0;
    for (const block of blocks) {
      await store.importWriter.findNotes({
        externalIds: block.notes!.map((n) => n.externalId!),
        ids: [],
      });
      added += (await store.importWriter.commit(block)).logsAdded;
    }
    const elapsed = performance.now() - start;
    expect(added).toBe(51_000);
    expect(elapsed).toBeLessThan(30_000);
    const again = await store.importWriter.commit(blocks[0]!);
    expect(again.logsAdded).toBe(0);
    store.close();
  }, 60_000);
});
