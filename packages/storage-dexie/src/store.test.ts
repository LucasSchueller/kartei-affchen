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
import { describeKarteiStoreContract } from '@kartei/core/testing';
import {
  DB_NAME,
  MIGRATIONS,
  applyMigrations,
  openDexieStore,
  useIndexedDbGlobals,
  type Migration,
} from './index.js';

/** All stores of the current schema (later versions list only changed tables). */
const LATEST = Object.assign({}, ...MIGRATIONS.map((m) => m.stores)) as Record<string, string>;

// liveQuery needs Dexie's global indexedDB; set and restore per test file
let restoreGlobals: () => void;
beforeAll(() => {
  restoreGlobals = useIndexedDbGlobals(new IDBFactory(), FakeKeyRange);
});
afterAll(() => restoreGlobals());

const open = (idb = new IDBFactory(), extra: Parameters<typeof openDexieStore>[0] = {}) =>
  openDexieStore({ indexedDB: idb, IDBKeyRange: FakeKeyRange, ...extra });

// every contract test gets its own empty fake database
describeKarteiStoreContract(() => open());

const baseNote = (deckId: string) => ({
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front: 'f', back: 'b' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
});

describe('openDexieStore', () => {
  it('keeps all data after closing and reopening the same database', async () => {
    const idb = new IDBFactory();
    const a = await open(idb);
    const deviceId = await a.settings.getDeviceId();
    const deck = await a.decks.create({ parentId: null, name: 'A' });
    const { note, cards } = await a.notes.create(baseNote(deck.id), [{ ordinal: 1, key: 'fwd' }]);
    await a.settings.updateUser({ dayStartHour: 6 });
    a.close();

    const b = await open(idb);
    expect(await b.settings.getDeviceId()).toBe(deviceId);
    expect(await b.decks.get(deck.id)).toEqual(deck);
    expect(await b.notes.get(note.id)).toEqual(note);
    expect(await b.cards.listByNotes([note.id])).toEqual(cards);
    expect((await b.settings.getUser()).dayStartHour).toBe(6);
    b.close();
  });

  it('creates a device id on first open', async () => {
    const store = await open();
    expect(await store.settings.getDeviceId()).toMatch(/^[0-9a-f-]{36}$/);
    store.close();
  });

  it('preserves unknown fields on patches', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(raw);
    const id = newId();
    const t = '2026-01-01T00:00:00.000Z';
    await raw.table('decks').add({
      id,
      parentId: null,
      archived: false,
      name: 'X',
      position: 'a0',
      presetId: null,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
      futureField: { a: 1 },
    });
    raw.close();
    const store = await open(idb);
    const u = await store.decks.update(id, { name: 'Y' });
    expect(u['futureField']).toEqual({ a: 1 });
    expect((await store.decks.get(id))?.['futureField']).toEqual({ a: 1 });
    store.close();
  });

  it('updatedAt rises even if the clock stands still', async () => {
    const fixed = new Date('2026-01-01T00:00:00.000Z');
    const store = await open(new IDBFactory(), { now: () => fixed });
    const d = await store.decks.create({ parentId: null, name: 'A' });
    const u = await store.decks.update(d.id, { name: 'B' });
    expect(u.updatedAt > d.updatedAt).toBe(true);
    store.close();
  });

  it('settings: defaults, update, validation', async () => {
    const store = await open();
    expect((await store.settings.getUser()).dayStartHour).toBe(4);
    const u = await store.settings.updateUser({ timezone: 'Europe/Berlin' });
    expect(u.timezone).toBe('Europe/Berlin');
    await expect(store.settings.updateUser({ dayStartHour: 99 })).rejects.toBeDefined();
    expect((await store.settings.getUser()).timezone).toBe('Europe/Berlin');
    store.close();
  });

  it('appends new decks and cards after the last sibling', async () => {
    const store = await open();
    const a = await store.decks.create({ parentId: null, name: 'A' });
    const b = await store.decks.create({ parentId: null, name: 'B' });
    expect(b.position > a.position).toBe(true);
    const n1 = await store.notes.create(baseNote(a.id), [{ ordinal: 1, key: 'fwd' }]);
    const n2 = await store.notes.create(baseNote(a.id), [{ ordinal: 1, key: 'fwd' }]);
    expect(n2.cards[0]!.position > n1.cards[0]!.position).toBe(true);
    store.close();
  });
});

describe('card reconciliation', () => {
  it('a reappearing card takes the new ordinal from the spec', async () => {
    const store = await open();
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { note } = await store.notes.create(baseNote(deck.id), [
      { ordinal: 1, key: 'fwd' },
      { ordinal: 2, key: 'rev' },
    ]);
    await store.notes.update(note.id, {}, [{ ordinal: 1, key: 'fwd' }]);
    const res = await store.notes.update(note.id, {}, [
      { ordinal: 1, key: 'fwd' },
      { ordinal: 5, key: 'rev' },
    ]);
    expect(res.cards.find((c) => c.id === cardIdFor(note.id, 'rev'))?.ordinal).toBe(5);
    store.close();
  });
});

describe('transactions', () => {
  it('notes.create is atomic: an invalid card spec leaves no note behind', async () => {
    const store = await open();
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const id = newId();
    await expect(
      store.notes.create({ ...baseNote(deck.id), id }, [
        { ordinal: 1, key: 'fwd' },
        { ordinal: -1, key: 'broken' },
      ]),
    ).rejects.toBeDefined();
    expect(await store.notes.get(id)).toBeUndefined();
    expect(await store.cards.listByNotes([id])).toEqual([]);
    store.close();
  });

  it('notes.update rolls back the note patch if card reconciliation fails', async () => {
    const store = await open();
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { note } = await store.notes.create(baseNote(deck.id), [{ ordinal: 1, key: 'fwd' }]);
    await expect(
      store.notes.update(note.id, { tags: ['changed'] }, [{ ordinal: -1, key: 'broken' }]),
    ).rejects.toBeDefined();
    expect((await store.notes.get(note.id))?.tags).toEqual([]);
    expect(await store.cards.listByNotes([note.id])).toHaveLength(1);
    store.close();
  });

  it('deck softDelete rolls back completely on failure', async () => {
    const store = await open();
    await expect(store.decks.softDelete(newId())).rejects.toBeDefined();
    const d = await store.decks.create({ parentId: null, name: 'A' });
    expect(await store.decks.get(d.id)).toBeDefined();
    store.close();
  });

  it('rejects a duplicate review log id without touching the card', async () => {
    const store = await open();
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await store.notes.create(baseNote(deck.id), [{ ordinal: 1, key: 'fwd' }]);
    const card: Card = cards[0]!;
    const after = { ...card.schedule, reps: 1 };
    const log: ReviewLog = {
      id: newId(),
      cardId: card.id,
      at: '2026-01-02T10:00:00.000Z',
      rating: 3 as const,
      durationMs: 1,
      mode: 'scheduled' as const,
      countedForFsrs: true,
      kind: 'review',
      fsrsBefore: card.schedule,
      fsrsAfter: after,
      scheduler: {
        model: 'FSRS-6',
        adapter: 1,
        desiredRetention: 0.9,
        learningSteps: [],
        relearningSteps: [],
        maximumInterval: 36500,
        enableFuzz: false,
        weightsId: null,
      },
      deviceId: newId(),
    };
    expect(await store.reviews.record(log, after, card.schedule)).toBe('ok');
    const again = { ...after, reps: 2 };
    await expect(store.reviews.record(log, again, after)).rejects.toBeDefined();
    expect((await store.cards.get(card.id))?.schedule.reps).toBe(1);
    store.close();
  });
});

describe('live', () => {
  const waitFor = async (get: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !get(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(get()).toBe(true);
  };

  it('emits the initial value and every change', async () => {
    const store = await open();
    const seen: string[][] = [];
    const sub = store
      .live(() => store.decks.list())
      .subscribe({
        next: (decks) => seen.push(decks.map((d) => d.name)),
      });
    await waitFor(() => seen.length >= 1);
    expect(seen.at(-1)).toEqual([]);
    await store.decks.create({ parentId: null, name: 'A' });
    await waitFor(() => seen.at(-1)?.join() === 'A');
    await store.decks.create({ parentId: null, name: 'B' });
    await waitFor(() => seen.at(-1)?.join() === 'A,B');
    sub.unsubscribe();
    const count = seen.length;
    await store.decks.create({ parentId: null, name: 'C' });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.length).toBe(count);
    store.close();
  });

  it('sees writes of a second connection to the same database', async () => {
    const idb = new IDBFactory();
    const a = await open(idb);
    const b = await open(idb);
    const seen: number[] = [];
    const sub = a.live(() => a.decks.list()).subscribe({ next: (d) => seen.push(d.length) });
    await waitFor(() => seen.length >= 1);
    await b.decks.create({ parentId: null, name: 'from b' });
    await waitFor(() => seen.at(-1) === 1);
    sub.unsubscribe();
    a.close();
    b.close();
  });
});

describe('migrations', () => {
  const t = '2026-01-01T00:00:00.000Z';

  it('opens a version 1 database that was filled by an earlier release', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(raw, [MIGRATIONS[0]!]);
    const deckId = newId();
    await raw.table('decks').add({
      id: deckId,
      parentId: null,
      archived: false,
      name: 'Old',
      position: 'a0',
      presetId: null,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    });
    raw.close();

    const store = await open(idb);
    expect((await store.decks.get(deckId))?.name).toBe('Old');
    store.close();
  });

  it('creates every table of ADR 0006 in version 1', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    store.close();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    await raw.open(); // without declared schema: reads the existing one
    expect(raw.tables.map((x) => x.name).sort()).toEqual(Object.keys(MIGRATIONS[0]!.stores).sort());
    raw.close();
  });

  it('runs all versions in order, including a placeholder future version', async () => {
    const idb = new IDBFactory();
    const v1 = new Dexie('mig', { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(v1, [MIGRATIONS[0]!]);
    await v1.table('decks').add({ id: 'd1', parentId: null, name: 'Old' });
    v1.close();

    const order: number[] = [];
    const future: Migration[] = [
      ...MIGRATIONS,
      {
        version: 3,
        stores: { ...LATEST, outbox: 'id' },
        upgrade: async (tx) => {
          order.push(3);
          await tx.table('decks').toCollection().modify({ migrated: true });
        },
      },
      {
        version: 4,
        stores: { ...LATEST, outbox: 'id' },
        upgrade: () => void order.push(4),
      },
    ];
    const v3 = new Dexie('mig', { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(v3, future);
    await v3.open();
    expect(order).toEqual([3, 4]);
    expect(await v3.table('decks').get('d1')).toMatchObject({ name: 'Old', migrated: true });
    expect(v3.tables.map((x) => x.name)).toContain('outbox');
    v3.close();
  });

  it('older code opens a newer database and keeps working', async () => {
    const idb = new IDBFactory();
    const newer = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(newer, [...MIGRATIONS, { version: 3, stores: { ...LATEST, outbox: 'id' } }]);
    await newer.open();
    newer.close();
    const store = await open(idb);
    const d = await store.decks.create({ parentId: null, name: 'A' });
    expect((await store.decks.get(d.id))?.name).toBe('A');
    store.close();
  });

  it('reports versionchange from a newer connection and closes', async () => {
    const idb = new IDBFactory();
    let notified = 0;
    const store = await open(idb, { onVersionChange: () => notified++ });
    const newer = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(newer, [...MIGRATIONS, { version: 3, stores: { ...LATEST, outbox: 'id' } }]);
    await newer.open();
    expect(notified).toBe(1);
    newer.close();
    store.close();
  });
});

describe('performance', () => {
  it('loads 1000 cards of a subtree in under one second', async () => {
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
    for (let i = 0; i < 1000; i++) {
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
    expect(loadedCards).toHaveLength(1000);
    expect(elapsed).toBeLessThan(1000);
    store.close();
  }, 30_000);
});
