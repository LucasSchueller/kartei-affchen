import { Dexie } from 'dexie';
import {
  IDBFactory,
  IDBKeyRange as FakeKeyRange,
  IDBObjectStore as FakeObjectStore,
} from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cardIdFor, newId, type Card, type ReviewLog } from '@kartei/core';
import { describeKarteiStoreContract } from '@kartei/core/testing';
import { hlcFromIso } from '@kartei/sync-protocol';
import {
  DB_NAME,
  MIGRATIONS,
  applyMigrations,
  openDexieStore,
  translateError,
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
let contractIdb = new IDBFactory();
describeKarteiStoreContract(() => open((contractIdb = new IDBFactory())), {
  sync: true,
  writeUnstamped: async (_store, deck) => {
    const raw = new Dexie(DB_NAME, { indexedDB: contractIdb, IDBKeyRange: FakeKeyRange });
    await raw.open();
    await raw.table('decks').put(deck);
    raw.close();
  },
});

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
  it('recomputes cards once that have logs but still count as new (app closed during a pull)', async () => {
    const idb = new IDBFactory();
    const a = await open(idb);
    const deck = await a.decks.create({ parentId: null, name: 'A' });
    const specs = [1, 2].map((n) => ({ ordinal: n, key: `c${n}` }));
    const { cards } = await a.notes.create(baseNote(deck.id), specs);
    a.close();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    await raw.open();
    await raw.table('reviewLogs').put({ id: newId(), cardId: cards[0]!.id, kind: 'review' });
    raw.close();

    const b = await open(idb);
    expect(await b.sync.recomputeQueue()).toEqual([cards[0]!.id]);
    await b.sync.clearRecompute([cards[0]!.id]);
    expect(await b.sync.recomputeQueue()).toEqual([]);
    b.close();
  });

  it('recomputes cards once whose reset an older app version stored without applying it', async () => {
    const idb = new IDBFactory();
    const a = await open(idb);
    const deck = await a.decks.create({ parentId: null, name: 'A' });
    const { cards } = await a.notes.create(baseNote(deck.id), [{ ordinal: 1, key: 'f' }]);
    const card = cards[0]!;
    a.close();
    // as the old version left it: the log is there, nothing is queued
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    await raw.open();
    await raw.table('reviewLogs').put({ id: newId(), cardId: card.id, kind: 'reset' });
    raw.close();

    const b = await open(idb);
    expect(await b.sync.recomputeQueue()).toEqual([card.id]);
    await b.sync.clearRecompute([card.id]);
    expect(await b.sync.recomputeQueue()).toEqual([]);
    b.close();
  });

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

  it('appends a duplicate review log id only once and leaves the card alone', async () => {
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
    expect(await store.reviews.record(log, after, card.schedule)).toBe('ok');
    expect(await store.reviews.listByCard(card.id)).toHaveLength(1);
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

  it('keeps version 2 data and unknown fields when upgrading to version 3', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(
      raw,
      MIGRATIONS.filter((m) => m.version <= 2),
    );
    const deckId = newId();
    const cardId = newId();
    const logId = newId();
    const sched = {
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
    };
    await raw.table('decks').add({
      id: deckId,
      parentId: null,
      archived: false,
      name: 'V2',
      position: 'a0',
      presetId: null,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
      future: 1,
    });
    await raw.table('cards').add({
      id: cardId,
      noteId: newId(),
      ordinal: 0,
      position: 'a0',
      schedule: sched,
      suspended: false,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    });
    await raw.table('reviewLogs').add({
      id: logId,
      cardId,
      at: t,
      rating: 3,
      durationMs: 1,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      fsrsBefore: sched,
      fsrsAfter: sched,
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
    });
    raw.close();

    const store = await open(idb);
    expect(await store.decks.get(deckId)).toMatchObject({ name: 'V2', future: 1 });
    expect((await store.reviews.listByCard(cardId)).map((l) => l.id)).toEqual([logId]);
    // old logs have no sessionId and are simply not found by session
    expect(await store.reviews.listBySession(newId())).toEqual([]);
    await store.sessions.put({ rootDeckId: deckId, schemaVersion: 1, updatedAt: t });
    expect(await store.sessions.get(deckId)).toBeDefined();
    store.close();
    const check = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    await check.open();
    expect(check.tables.map((x) => x.name)).toEqual(expect.arrayContaining(['sessions', 'logs']));
    expect(check.table('reviewLogs').schema.idxByName['sessionId']).toBeDefined();
    check.close();
  });

  it('runs every version one after the other on a database of each older version', async () => {
    for (const from of [1, 2]) {
      const idb = new IDBFactory();
      const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
      applyMigrations(
        raw,
        MIGRATIONS.filter((m) => m.version <= from),
      );
      await raw
        .table('decks')
        .add({ id: 'd', parentId: null, name: `from ${from}`, deletedAt: null });
      raw.close();
      const store = await open(idb);
      expect((await store.decks.list()).map((d) => d.name)).toEqual([`from ${from}`]);
      store.close();
    }
  });

  it('older code (version 2) opens a version 3 database', async () => {
    const idb = new IDBFactory();
    (await open(idb)).close();
    const older = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(
      older,
      MIGRATIONS.filter((m) => m.version <= 2),
    );
    await older.open();
    older.close();
  });

  it('reports a newer connection through onFatal as version_change', async () => {
    const idb = new IDBFactory();
    const seen: string[] = [];
    const store = await open(idb);
    store.onFatal((e) => seen.push(e.code));
    const newer = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(newer, [...MIGRATIONS, { version: 6, stores: { outbox2: 'id' } }]);
    await newer.open();
    expect(seen).toEqual(['version_change']);
    newer.close();
    store.close();
  });

  it('creates every table of ADR 0006 and later versions', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    store.close();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    await raw.open(); // without declared schema: reads the existing one
    expect(raw.tables.map((x) => x.name).sort()).toEqual(Object.keys(LATEST).sort());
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
        version: 6,
        stores: { ...LATEST, outbox2: 'id' },
        upgrade: async (tx) => {
          order.push(6);
          await tx.table('decks').toCollection().modify({ migrated: true });
        },
      },
      {
        version: 7,
        stores: { ...LATEST, outbox2: 'id' },
        upgrade: () => void order.push(7),
      },
    ];
    const v3 = new Dexie('mig', { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(v3, future);
    await v3.open();
    expect(order).toEqual([6, 7]);
    expect(await v3.table('decks').get('d1')).toMatchObject({ name: 'Old', migrated: true });
    expect(v3.tables.map((x) => x.name)).toContain('outbox2');
    v3.close();
  });

  it('upgrades version 4 with existing links: back references use the new indexes (ADR 0019 section 1)', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(
      raw,
      MIGRATIONS.filter((m) => m.version <= 4),
    );
    const link = (id: string, to: object) => ({
      id,
      fromNoteId: 'n1',
      to,
      kind: 'related',
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    });
    await raw
      .table('links')
      .bulkAdd([
        link('l1', { noteId: 'n2' }),
        link('l2', { deckId: 'd9' }),
        link('l3', { tag: 'x' }),
      ]);
    raw.close();

    const store = await open(idb);
    expect((await store.links.listTo('n2')).map((l) => l.id)).toEqual(['l1']);
    expect((await store.links.listToDeck('d9')).map((l) => l.id)).toEqual(['l2']);
    expect((await store.links.listToTag('x')).map((l) => l.id)).toEqual(['l3']);
    expect((await store.links.listFrom('n1')).map((l) => l.id).sort()).toEqual(['l1', 'l2', 'l3']);
    store.close();
  });

  it('opens a version 3 database with data as version 4 and derives clocks from updatedAt', async () => {
    const idb = new IDBFactory();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(
      raw,
      MIGRATIONS.filter((m) => m.version <= 3),
    );
    const deckId = newId();
    const mediaId = newId();
    const hash = 'ab'.repeat(32);
    const updated = '2026-02-03T04:05:06.000Z';
    await raw.table('decks').add({
      id: deckId,
      parentId: null,
      archived: false,
      name: 'V3',
      position: 'a0',
      presetId: null,
      createdAt: t,
      updatedAt: updated,
      deletedAt: null,
    });
    await raw
      .table('media')
      .add({ id: mediaId, mime: 'image/webp', hash, createdAt: t, updatedAt: t, deletedAt: null });
    await raw
      .table('mediaBlobs')
      .add({ id: mediaId, blob: new Blob(['x'], { type: 'image/webp' }) });
    raw.close();

    const store = await open(idb);
    expect((await store.decks.get(deckId))?.name).toBe('V3');
    // legacy data is not queued, clocks derive from updatedAt for every path
    expect(await store.sync.outboxSize()).toBe(0);
    const scan = await store.sync.scanAll(null, 100);
    const deck = scan.changes.find((c) => c.id === deckId)!;
    const device = await store.settings.getDeviceId();
    const expected = hlcFromIso(updated, device);
    expect(deck.f.name?.h).toBe(expected);
    expect(deck.f.parentId?.h).toBe(expected);
    // the first edit stamps only the changed path with a newer clock, others keep derived ones
    await store.decks.update(deckId, { name: 'V4' });
    const p = await store.sync.pending(10);
    const change = p.changes.find((c) => c.id === deckId)!;
    expect(Object.keys(change.f).filter((k) => k !== 'updatedAt')).toEqual(['name']);
    expect(change.f.name!.h > expected).toBe(true);
    // blob hash backfilled and an upload queued
    expect(await store.media.getBlobHash(mediaId)).toBe(hash);
    expect(await store.media.listDueUploads(0, 10)).toEqual([{ hash, mediaId }]);
    expect(await store.media.listMissingBlobs(10)).toEqual([]);
    store.close();
  });

  it('older code opens a newer database and keeps working', async () => {
    const idb = new IDBFactory();
    const newer = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(newer, [...MIGRATIONS, { version: 6, stores: { ...LATEST, outbox2: 'id' } }]);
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
    applyMigrations(newer, [...MIGRATIONS, { version: 6, stores: { ...LATEST, outbox2: 'id' } }]);
    await newer.open();
    expect(notified).toBe(1);
    newer.close();
    store.close();
  });
});

describe('error translation', () => {
  it('maps QuotaExceededError, also nested in an AbortError, to storage_quota', () => {
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError', inner: quota });
    const deeper = Object.assign(new Error('x'), { name: 'AbortError', inner: abort });
    for (const e of [quota, abort, deeper]) {
      expect(translateError(e)).toMatchObject({ code: 'storage_quota' });
    }
  });

  it('maps open and version errors and leaves other errors alone', () => {
    const named = (name: string) => Object.assign(new Error(name), { name });
    expect(translateError(named('OpenFailedError'))).toMatchObject({ code: 'storage_unavailable' });
    expect(translateError(named('VersionError'))).toMatchObject({
      code: 'version_change',
      retryable: true,
    });
    const plain = new Error('boom');
    expect(translateError(plain)).toBe(plain);
  });

  it('maps a lost connection to storage_interrupted, but not an abort caused by the data', () => {
    const named = (name: string, inner?: Error) =>
      Object.assign(new Error(name), { name, ...(inner ? { inner } : {}) });
    for (const e of [named('UnknownError'), named('InvalidStateError'), named('AbortError')]) {
      expect(translateError(e)).toMatchObject({ code: 'storage_interrupted', retryable: true });
    }
    const conflict = named('AbortError', named('ConstraintError'));
    expect(translateError(conflict)).toBe(conflict);
  });

  it('translates a quota error raised inside a write transaction', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError', inner: quota });
    const spy = vi.spyOn(Dexie.prototype, 'transaction').mockRejectedValue(abort);
    try {
      await expect(store.decks.create({ parentId: null, name: 'A' })).rejects.toMatchObject({
        code: 'storage_quota',
      });
    } finally {
      spy.mockRestore();
      store.close();
    }
  });

  it('translates a quota error on media.put and writes nothing', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError', inner: quota });
    const id = newId();
    const spy = vi.spyOn(Dexie.prototype, 'transaction').mockRejectedValue(abort);
    try {
      await expect(
        store.media.put({ id, mime: 'image/webp', hash: 'a'.repeat(64) }, new Blob(['x'])),
      ).rejects.toMatchObject({ code: 'storage_quota' });
    } finally {
      spy.mockRestore();
    }
    expect(await store.media.get(id)).toBeUndefined();
    expect(await store.media.getBlob(id)).toBeUndefined();
    store.close();
  });

  it('media.put is atomic: a failing blob write leaves neither metadata nor blob', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    // fail the blob write inside the transaction, after the metadata was added
    const proto = FakeObjectStore.prototype as { put: (...a: unknown[]) => unknown };
    const original = proto.put;
    let blocked = 0;
    proto.put = function (this: { name: string }, ...args: unknown[]): unknown {
      if (this.name === 'mediaBlobs') {
        blocked++;
        throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      }
      return original.apply(this, args);
    };
    const id = newId();
    try {
      await expect(
        store.media.put({ id, mime: 'image/webp', hash: 'a'.repeat(64) }, new Blob(['x'])),
      ).rejects.toMatchObject({ code: 'storage_quota' });
      expect(blocked).toBe(1);
    } finally {
      proto.put = original;
    }
    expect(await store.media.get(id)).toBeUndefined();
    expect(await store.media.getBlob(id)).toBeUndefined();
    expect(await store.media.list()).toEqual([]);
    store.close();
  });

  it('import commit is atomic: a quota error while appending logs leaves nothing of the block', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    const t = '2026-01-01T00:00:00.000Z';
    const deck = {
      id: newId(),
      parentId: null,
      name: 'D',
      position: 'a0',
      presetId: null,
      archived: false,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    };
    const note = { ...baseNote(deck.id), id: newId(), createdAt: t, updatedAt: t, deletedAt: null };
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
    const card = {
      id: cardIdFor(note.id, 'fwd'),
      noteId: note.id,
      ordinal: 1,
      position: 'a0',
      schedule,
      suspended: false,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    };
    const log = (): ReviewLog => ({
      id: newId(),
      cardId: card.id,
      at: t,
      rating: 3,
      durationMs: 0,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      fsrsBefore: schedule,
      fsrsAfter: schedule,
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
    });
    const batch = { decks: [deck], notes: [note], cards: [card], logs: [log(), log(), log()] };
    // the disk fills up when the second log is added, after deck, note and card were written
    const proto = FakeObjectStore.prototype as { add: (...a: unknown[]) => unknown };
    const original = proto.add;
    let logAdds = 0;
    proto.add = function (this: { name: string }, ...args: unknown[]): unknown {
      if (this.name === 'reviewLogs' && ++logAdds === 2) {
        throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      }
      return original.apply(this, args);
    };
    try {
      await expect(store.importWriter.commit(batch)).rejects.toMatchObject({
        code: 'storage_quota',
      });
      expect(logAdds).toBe(2);
    } finally {
      proto.add = original;
    }
    expect(await store.importWriter.findDecks([deck.id])).toEqual([]);
    expect(await store.importWriter.findNotes({ externalIds: [], ids: [note.id] })).toEqual([]);
    expect(await store.importWriter.listCardsByNotes([note.id])).toEqual([]);
    expect(await store.importWriter.listLogsByCards([card.id])).toEqual([]);
    // the same block can be written once space is back
    expect(await store.importWriter.commit(batch)).toEqual({ logsAdded: 3, logsSkipped: 0 });
    store.close();
  });

  it('translates invalid data to validation without leaking content, also outside rw', async () => {
    const idb = new IDBFactory();
    const store = await open(idb);
    await expect(
      store.sessions.put({ rootDeckId: 'secret-content', schemaVersion: 0, updatedAt: 'x' }),
    ).rejects.toMatchObject({ code: 'validation' });
    store.close();
    const raw = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(raw);
    await raw.table('meta').put({ key: 'userSettings', value: { dayStartHour: 'secret' } });
    raw.close();
    const again = await open(idb);
    const err: unknown = await again.settings.getUser().catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'validation' });
    expect(String((err as Error).message)).not.toContain('secret');
    // the Zod error (issues quote content) is not kept as cause; only counts remain
    expect((err as { cause?: unknown }).cause).toBeUndefined();
    expect((err as { details?: unknown }).details).toEqual({
      issues: expect.any(Number) as number,
      depth: 1,
    });
    expect(JSON.stringify((err as { details?: unknown }).details)).not.toContain('dayStartHour');
    again.close();
  });

  it('reports a blocked upgrade through onFatal', async () => {
    const idb = new IDBFactory();
    const old = new Dexie(DB_NAME, { indexedDB: idb, IDBKeyRange: FakeKeyRange });
    applyMigrations(
      old,
      MIGRATIONS.filter((m) => m.version <= 2),
    );
    old.on('versionchange', () => false); // an old tab that does not close
    await old.open();
    const seen: string[] = [];
    const opening = open(idb, { onFatal: (e) => seen.push(e.code) });
    await vi.waitFor(() => expect(seen).toContain('blocked'));
    old.close();
    (await opening).close();
  });
});
