// Timing test: runs in the serial perf pass (`test:perf`), not in the parallel unit run.
import { Dexie } from 'dexie';
import { IDBFactory, IDBKeyRange as FakeKeyRange } from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cardIdFor, newId, type Card, type KarteiStore, type Note } from '@kartei/core';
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
});
