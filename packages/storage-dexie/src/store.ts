import { Dexie, liveQuery, type Table } from 'dexie';
import {
  CardSchema,
  DEFAULT_USER_SETTINGS,
  DeckSchema,
  NoteSchema,
  PresetSchema,
  ReviewLogSchema,
  UserSettingsSchema,
  buildDeckTree,
  canMoveDeck,
  cardIdFor,
  descendantIds,
  newId,
  positionBetween,
  scheduleEquals,
  type Card,
  type CardSchedule,
  type CardSpec,
  type Deck,
  type Id,
  type KarteiStore,
  type Note,
  type Preset,
  type ReviewLog,
  type Subscribable,
  type UserSettings,
} from '@kartei/core';
import { DB_NAME, applyMigrations } from './schema.js';

export interface OpenDexieStoreOptions {
  name?: string;
  indexedDB?: IDBFactory;
  IDBKeyRange?: typeof IDBKeyRange;
  now?: () => Date;
  /** Called when another tab upgrades the database or blocks our upgrade; the app shows a reload hint. */
  onVersionChange?: () => void;
}

interface MetaRow {
  key: string;
  value: unknown;
}

interface Parser<T> {
  parse(value: unknown): T;
}

// `declare` is essential: a plain field would overwrite the table properties Dexie defines.
class KarteiDb extends Dexie {
  declare meta: Table<MetaRow, string>;
  declare decks: Table<Deck, string>;
  declare presets: Table<Preset, string>;
  declare notes: Table<Note, string>;
  declare cards: Table<Card, string>;
  declare reviewLogs: Table<ReviewLog, string>;
}

const NEW_SCHEDULE: CardSchedule = {
  due: '2000-01-01T00:00:00.000Z',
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

const USER_KEY = 'userSettings';
const DEVICE_KEY = 'deviceId';

const maxPosition = (items: readonly { position: string }[]): string | null =>
  items.reduce<string | null>((m, x) => (m === null || x.position > m ? x.position : m), null);

/**
 * Rows whose indexed field is one of `keys`. Few keys use one indexed read each; many keys
 * (e.g. all notes of a big subtree) scan the table once, because `anyOf` and thousands of
 * single lookups are far slower than a scan (measured with fake-indexeddb, ADR 0006).
 */
async function byIndex<T>(
  table: Table<T, string>,
  index: string,
  keys: readonly string[],
): Promise<T[]> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return [];
  if (unique.length <= 16) {
    return (await Promise.all(unique.map((k) => table.where(index).equals(k).toArray()))).flat();
  }
  const wanted = new Set(unique);
  return table
    .filter((row) => wanted.has((row as Record<string, string>)[index] as string))
    .toArray();
}

/** Opens (and migrates) the local database and returns the store (ADR 0006). */
export async function openDexieStore(o: OpenDexieStoreOptions = {}): Promise<KarteiStore> {
  // `liveQuery` only runs if Dexie's global dependency is set (it ignores the per-instance
  // option); without a browser `indexedDB` (tests) fall back to the injected factory.
  if (o.indexedDB && !Dexie.dependencies.indexedDB) {
    Dexie.dependencies.indexedDB = o.indexedDB;
    if (o.IDBKeyRange) Dexie.dependencies.IDBKeyRange = o.IDBKeyRange;
  }
  const db = new KarteiDb(o.name ?? DB_NAME, {
    ...(o.indexedDB ? { indexedDB: o.indexedDB } : {}),
    ...(o.IDBKeyRange ? { IDBKeyRange: o.IDBKeyRange } : {}),
  });
  applyMigrations(db);
  const clock = o.now ?? (() => new Date());
  let last = 0;
  // strictly increasing timestamps, so updatedAt always rises, even within one millisecond
  const now = (): string => {
    last = Math.max(clock().getTime(), last + 1);
    return new Date(last).toISOString();
  };
  const notify = (): void => o.onVersionChange?.();
  db.on('versionchange', () => {
    db.close();
    notify();
    return false;
  });
  db.on('blocked', notify);
  await db.open();

  const check = <T>(schema: Parser<T>, value: unknown): T => schema.parse(value);
  const rw = <R>(fn: () => Promise<R>): Promise<R> =>
    db.transaction('rw', [db.meta, db.decks, db.presets, db.notes, db.cards, db.reviewLogs], fn);
  const ro = <R>(fn: () => Promise<R>): Promise<R> => db.transaction('r', [db.meta], fn);

  const alive = <T extends { deletedAt: string | null }>(x: T | undefined): T | undefined =>
    x && x.deletedAt === null ? x : undefined;
  const liveDecks = async (): Promise<Deck[]> =>
    (await db.decks.toArray()).filter((d) => d.deletedAt === null);
  const need = async <T extends { deletedAt: string | null }>(
    table: Table<T, string>,
    id: Id,
  ): Promise<T> => {
    const v = alive(await table.get(id));
    if (!v) throw new Error(`not found: ${id}`);
    return v;
  };

  async function patchEntity<T extends { id: string; deletedAt: string | null }>(
    table: Table<T, string>,
    schema: Parser<T>,
    id: Id,
    patch: object,
  ): Promise<T> {
    const next = check(schema, { ...(await need(table, id)), ...patch, updatedAt: now() });
    await table.put(next);
    return next;
  }

  /** Makes the note's cards match the specs; must run inside a transaction. */
  async function reconcile(note: Note, specs: readonly CardSpec[]): Promise<Card[]> {
    const t = now();
    const existing = await db.cards.where('noteId').equals(note.id).toArray();
    const byId = new Map(existing.map((c) => [c.id, c]));
    const wanted = new Set<Id>();
    let tail: string | null = null;
    let tailLoaded = false;
    for (const spec of specs) {
      const id = cardIdFor(note.id, spec.key);
      wanted.add(id);
      const cur = byId.get(id);
      if (cur) {
        if (cur.deletedAt !== null) {
          await db.cards.put(check(CardSchema, { ...cur, deletedAt: null, updatedAt: t }));
        }
        continue;
      }
      if (!tailLoaded) {
        const siblings = await byIndex(db.notes, 'deckId', [note.deckId]);
        tail = maxPosition(
          await byIndex(
            db.cards,
            'noteId',
            siblings.map((n) => n.id),
          ),
        );
        tailLoaded = true;
      }
      tail = positionBetween(tail, null);
      await db.cards.add(
        check(CardSchema, {
          id,
          noteId: note.id,
          ordinal: spec.ordinal,
          position: tail,
          schedule: { ...NEW_SCHEDULE },
          suspended: false,
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        }),
      );
    }
    for (const c of existing) {
      if (c.deletedAt === null && !wanted.has(c.id)) {
        await db.cards.put(check(CardSchema, { ...c, deletedAt: t, updatedAt: t }));
      }
    }
    return (await db.cards.where('noteId').equals(note.id).toArray()).filter(
      (c) => c.deletedAt === null,
    );
  }

  async function softDeleteNotes(noteIds: readonly Id[], t: string): Promise<void> {
    const notes = (await db.notes.bulkGet([...noteIds])).filter(
      (n): n is Note => n !== undefined && n.deletedAt === null,
    );
    await db.notes.bulkPut(notes.map((n) => ({ ...n, deletedAt: t, updatedAt: t })));
    const cards = (await byIndex(db.cards, 'noteId', noteIds)).filter((c) => c.deletedAt === null);
    await db.cards.bulkPut(cards.map((c) => ({ ...c, deletedAt: t, updatedAt: t })));
  }

  async function readUser(): Promise<UserSettings> {
    const row = await db.meta.get(USER_KEY);
    if (row) return check(UserSettingsSchema, row.value);
    return { ...DEFAULT_USER_SETTINGS, updatedAt: '1970-01-01T00:00:00.000Z' };
  }

  const store: KarteiStore = {
    decks: {
      list: () => liveDecks(),
      get: async (id) => alive(await db.decks.get(id)),
      create: (input) =>
        rw(async () => {
          const t = now();
          const siblings = (await liveDecks()).filter((d) => d.parentId === input.parentId);
          const deck = check(DeckSchema, {
            archived: false,
            presetId: null,
            ...input,
            id: input.id ?? newId(),
            position: input.position ?? positionBetween(maxPosition(siblings), null),
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          await db.decks.add(deck);
          return deck;
        }),
      update: (id, patch) => rw(() => patchEntity(db.decks, DeckSchema, id, patch)),
      move: (id, parentId, position) =>
        rw(async () => {
          const decks = await liveDecks();
          if (!decks.some((d) => d.id === id)) throw new Error(`not found: ${id}`);
          if (!canMoveDeck(decks, id, parentId)) {
            throw new Error('cannot move a deck into its own subtree');
          }
          return patchEntity(db.decks, DeckSchema, id, { parentId, position });
        }),
      softDelete: (id) =>
        rw(async () => {
          const decks = await liveDecks();
          const ids = descendantIds(buildDeckTree(decks), id);
          if (ids.length === 0) throw new Error(`not found: ${id}`);
          const t = now();
          const set = new Set(ids);
          await db.decks.bulkPut(
            decks.filter((d) => set.has(d.id)).map((d) => ({ ...d, deletedAt: t, updatedAt: t })),
          );
          const noteIds = (await byIndex(db.notes, 'deckId', ids)).map((n) => n.id);
          await softDeleteNotes(noteIds, t);
        }),
    },
    presets: {
      list: async () => (await db.presets.toArray()).filter((p) => p.deletedAt === null),
      get: async (id) => alive(await db.presets.get(id)),
      create: (input) =>
        rw(async () => {
          const t = now();
          const preset = check(PresetSchema, {
            ...input,
            id: input.id ?? newId(),
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          await db.presets.add(preset);
          return preset;
        }),
      update: (id, patch) => rw(() => patchEntity(db.presets, PresetSchema, id, patch)),
      softDelete: (id) =>
        rw(async () => {
          await patchEntity(db.presets, PresetSchema, id, { deletedAt: now() });
        }),
    },
    notes: {
      get: async (id) => alive(await db.notes.get(id)),
      listByDecks: async (deckIds) =>
        (await byIndex(db.notes, 'deckId', deckIds)).filter((n) => n.deletedAt === null),
      create: (input, specs) =>
        rw(async () => {
          const t = now();
          const note = check(NoteSchema, {
            ...input,
            id: input.id ?? newId(),
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          await db.notes.add(note);
          return { note, cards: await reconcile(note, specs) };
        }),
      update: (id, patch, specs) =>
        rw(async () => {
          const note = await patchEntity(db.notes, NoteSchema, id, patch);
          return { note, cards: await reconcile(note, specs) };
        }),
      softDelete: (id) =>
        rw(async () => {
          await need(db.notes, id);
          await softDeleteNotes([id], now());
        }),
    },
    cards: {
      get: async (id) => alive(await db.cards.get(id)),
      listByNotes: async (noteIds) =>
        (await byIndex(db.cards, 'noteId', noteIds)).filter((c) => c.deletedAt === null),
      update: (id, patch) => rw(() => patchEntity(db.cards, CardSchema, id, patch)),
      setSchedule: (id, schedule) => rw(() => patchEntity(db.cards, CardSchema, id, { schedule })),
    },
    reviews: {
      listByCard: (cardId) => db.reviewLogs.where('cardId').equals(cardId).toArray(),
      listSince: async (atIso) =>
        (await db.reviewLogs.where('at').aboveOrEqual(atIso).toArray()).sort((a, b) =>
          a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1,
        ),
      record: (log, after, expectedBefore) =>
        rw(async () => {
          const entry = check(ReviewLogSchema, log);
          const card = await need(db.cards, entry.cardId);
          if (!scheduleEquals(card.schedule, expectedBefore)) return 'stale' as const;
          await db.reviewLogs.add(entry);
          await db.cards.put(check(CardSchema, { ...card, schedule: after, updatedAt: now() }));
          return 'ok' as const;
        }),
    },
    settings: {
      getUser: () => ro(() => readUser()),
      updateUser: (patch) =>
        rw(async () => {
          const next = check(UserSettingsSchema, {
            ...(await readUser()),
            ...patch,
            updatedAt: now(),
          });
          await db.meta.put({ key: USER_KEY, value: next });
          return next;
        }),
      getDeviceId: () =>
        rw(async () => {
          const row = await db.meta.get(DEVICE_KEY);
          if (typeof row?.value === 'string') return row.value;
          const id = newId();
          await db.meta.put({ key: DEVICE_KEY, value: id });
          return id;
        }),
    },
    live: <T>(query: () => Promise<T>): Subscribable<T> => ({
      subscribe(observer) {
        const sub = liveQuery(query).subscribe({
          next: (v) => observer.next(v),
          error: (e: unknown) => observer.error?.(e),
        });
        return { unsubscribe: () => sub.unsubscribe() };
      },
    }),
    close: () => db.close(),
  };

  await store.settings.getDeviceId();
  return store;
}
