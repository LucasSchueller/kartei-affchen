import { Dexie, liveQuery, type Table } from 'dexie';
import {
  CardSchema,
  DayPlanSchema,
  ExamSchema,
  GlossaryEntrySchema,
  GlossarySchema,
  LinkSchema,
  DEFAULT_USER_SETTINGS,
  DeckSchema,
  IsoDateTimeSchema,
  NoteSchema,
  PresetSchema,
  MediaSchema,
  SourceSchema,
  KarteiError,
  contentTimeOf,
  parseImportBatch,
  parseImportReportRecord,
  ReviewLogSchema,
  StoredSessionSchema,
  toKarteiError,
  UserSettingsSchema,
  buildDeckTree,
  canMoveDeck,
  cardIdFor,
  deletedNote,
  descendantIds,
  newId,
  positionBetween,
  reviewLogEquals,
  scheduleEquals,
  type Card,
  type ExportReader,
  type ImportBatch,
  type ImportWriter,
  type CardSchedule,
  type CardSpec,
  type DayPlan,
  type Deck,
  type Id,
  type MediaUploadEntry,
  type Source,
  type KarteiStore,
  type Note,
  type Preset,
  type ReviewLog,
  type Subscribable,
  type UserSettings,
} from '@kartei/core';
import { DB_NAME, applyMigrations } from './schema.js';
import { KarteiDb, type MediaBlobRow } from './db.js';
import { createLedger } from './ledger.js';
import { SETTINGS_RECORD_ID, type SyncedTable } from '@kartei/sync-protocol';

export interface OpenDexieStoreOptions {
  name?: string;
  indexedDB?: IDBFactory;
  IDBKeyRange?: typeof IDBKeyRange;
  now?: () => Date;
  /** Recorded with quarantined sync items (ADR 0017 section 5). */
  appVersion?: string;
  /** Called when another tab upgrades the database or blocks our upgrade; the app shows a reload hint. */
  onVersionChange?: () => void;
  /** Called with the same events as `store.onFatal` (also those before the store is returned). */
  onFatal?: (e: KarteiError) => void;
}

interface Parser<T> {
  parse(value: unknown): T;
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

/** Name of the error or of any error nested in `inner`/`cause` (Dexie wraps the original). */
function errorNames(e: unknown): string[] {
  const names: string[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i++) {
    const o = cur as { name?: unknown; inner?: unknown; cause?: unknown };
    if (typeof o.name === 'string') names.push(o.name);
    cur = o.inner ?? o.cause;
  }
  return names;
}

/**
 * `validation` from a ZodError without the error itself as `cause`: issues can quote stored
 * content and key names from user data. Only the number of issues and the deepest path stay.
 */
function validationError(e: unknown): KarteiError {
  let issues: readonly { path?: readonly unknown[] }[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i++) {
    const o = cur as { name?: unknown; issues?: unknown; inner?: unknown; cause?: unknown };
    if (o.name === 'ZodError' && Array.isArray(o.issues)) {
      issues = o.issues as typeof issues;
      break;
    }
    cur = o.inner ?? o.cause;
  }
  const depth = issues.reduce((m, x) => Math.max(m, x.path?.length ?? 0), 0);
  return new KarteiError('validation', 'stored or given data is invalid', {
    details: { issues: issues.length, depth },
  });
}

const INTERRUPTED = [
  'AbortError',
  'InvalidStateError',
  'UnknownError',
  'TransactionInactiveError',
  'TimeoutError',
];
const DATA_ERRORS = ['ConstraintError', 'DataError', 'DataCloneError', 'BulkError'];

/** Maps Dexie/IndexedDB failures to the error model of ADR 0009; other errors pass through. */
export function translateError(e: unknown): unknown {
  if (e instanceof KarteiError) return e;
  const names = errorNames(e);
  const has = (n: string): boolean => names.includes(n);
  // Dexie reports a full disk as AbortError with the quota error as `inner`
  if (has('QuotaExceededError')) {
    return new KarteiError('storage_quota', 'storage quota exceeded', { cause: e });
  }
  if (has('VersionError') || has('DatabaseClosedError')) {
    return new KarteiError('version_change', 'database was closed or upgraded', {
      cause: e,
      retryable: true,
    });
  }
  if (has('OpenFailedError') || has('MissingAPIError')) {
    return new KarteiError('storage_unavailable', 'local storage is not available', {
      cause: e,
    });
  }
  // never include the issues: they may quote stored content
  if (has('ZodError')) return validationError(e);
  // iOS drops the connection of a sleeping app ("Connection to Indexed Database server lost").
  // An abort caused by the data itself is a defect and passes through.
  if (INTERRUPTED.some(has) && !DATA_ERRORS.some(has)) {
    return new KarteiError('storage_interrupted', 'local storage was interrupted', {
      cause: e,
      retryable: true,
    });
  }
  return e;
}

/**
 * Wraps every repository method so rejections and synchronous throws are translated. Not
 * `async` on purpose: results stay Dexie promises, so `liveQuery` keeps observing (see
 * docs/brain/wissen/dexie.md).
 */
function guarded<T extends object>(repo: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, fn] of Object.entries(repo)) {
    out[k] =
      typeof fn === 'function'
        ? (...args: unknown[]): unknown => {
            try {
              const r = (fn as (...a: unknown[]) => unknown)(...args);
              return typeof (r as { then?: unknown } | null)?.then === 'function'
                ? Dexie.Promise.resolve(r as PromiseLike<unknown>).then(undefined, (e: unknown) => {
                    throw translateError(e);
                  })
                : r;
            } catch (e) {
              throw translateError(e);
            }
          }
        : fn;
  }
  return out as T;
}

const USER_KEY = 'userSettings';
const DEVICE_KEY = 'deviceId';
const LAST_BACKUP_KEY = 'lastBackupAt';
const LAST_IMPORT_REPORT_KEY = 'lastImportReport';

const uploadEntry = (hash: string, mediaId: Id, state: 'pending' | 'done'): MediaUploadEntry => ({
  hash,
  mediaId,
  state,
  attempts: 0,
  nextAttemptAt: 0,
});

const maxPosition = (items: readonly { position: string }[]): string | null =>
  items.reduce<string | null>((m, x) => (m === null || x.position > m ? x.position : m), null);

/**
 * Rows whose indexed field is one of `keys`, always via `getAll`-style reads (fast in browsers
 * and in fake-indexeddb, unlike `anyOf`, which walks a cursor per row): few keys use one
 * `equals` read each; many keys are sorted and read as one range [min, max], then filtered.
 * A range never reads more than the whole table.
 */
function byIndex<T>(table: Table<T, string>, index: string, keys: readonly string[]): Promise<T[]> {
  const unique = [...new Set(keys)].sort();
  if (unique.length === 0) return Dexie.Promise.resolve([]);
  // Primary keys come from the index (observes the index range, so new rows are noticed), the
  // rows from `bulkGet` (observes exactly these primary keys, so edits that keep the indexed
  // value are noticed too). Never rely on an index read alone to see edits of the rows it returns.
  // Deliberately a Dexie promise chain: a native async function here would end the liveQuery
  // zone for every read after the caller awaits it, so later reads would not be observed.
  const primaryKeys: Promise<string[]> =
    unique.length <= 16
      ? Dexie.Promise.all(unique.map((k) => table.where(index).equals(k).primaryKeys())).then(
          (lists) => lists.flat(),
        )
      : table.where(index).between(unique[0]!, unique.at(-1)!, true, true).primaryKeys();
  const wanted = new Set(unique);
  return primaryKeys
    .then((pks) => table.bulkGet(pks))
    .then((rows) =>
      rows
        .filter((r): r is T => r !== undefined)
        .filter((row) => wanted.has(Dexie.getByKeyPath(row as object, index) as string)),
    );
}

/**
 * Rows whose indexed field equals one of `keys`, one `equals` read each (blocks of an import
 * are small). Primary keys first, rows via `bulkGet`, like `byIndex`; a Dexie promise chain
 * (never `async`) so live queries keep observing.
 */
function byEquals<T>(
  table: Table<T, string>,
  index: string,
  keys: readonly string[],
): Promise<T[]> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return Dexie.Promise.resolve([]);
  return Dexie.Promise.all(unique.map((k) => table.where(index).equals(k).primaryKeys()))
    .then((lists) => table.bulkGet(lists.flat()))
    .then((rows) => rows.filter((r): r is T => r !== undefined));
}

const compareLogs = (a: ReviewLog, b: ReviewLog): number =>
  a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1;

/**
 * Sets Dexie's global `indexedDB`/`IDBKeyRange` and returns a function that restores the old
 * values. Needed in tests only: `liveQuery` ignores the per-instance option and does nothing
 * without the global dependency. Call in `beforeAll`, restore in `afterAll`.
 */
export function useIndexedDbGlobals(idb: IDBFactory, keyRange: typeof IDBKeyRange): () => void {
  const prev = {
    indexedDB: Dexie.dependencies.indexedDB,
    IDBKeyRange: Dexie.dependencies.IDBKeyRange,
  };
  Dexie.dependencies.indexedDB = idb;
  Dexie.dependencies.IDBKeyRange = keyRange;
  return () => {
    Dexie.dependencies.indexedDB = prev.indexedDB;
    Dexie.dependencies.IDBKeyRange = prev.IDBKeyRange;
  };
}

/** Opens (and migrates) the local database and returns the store (ADR 0006). */
export async function openDexieStore(o: OpenDexieStoreOptions = {}): Promise<KarteiStore> {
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
  const fatalListeners = new Set<(e: KarteiError) => void>();
  if (o.onFatal) fatalListeners.add(o.onFatal);
  const fatal = (e: KarteiError): void => {
    for (const l of [...fatalListeners]) l(e);
  };
  db.on('versionchange', () => {
    db.close();
    o.onVersionChange?.();
    fatal(
      new KarteiError('version_change', 'another tab upgraded the database', { retryable: true }),
    );
    return false;
  });
  db.on('blocked', () => {
    o.onVersionChange?.();
    fatal(
      new KarteiError('blocked', 'database upgrade is blocked by another tab', { retryable: true }),
    );
  });
  try {
    await db.open();
  } catch (e) {
    throw toKarteiError(translateError(e));
  }

  const check = <T>(schema: Parser<T>, value: unknown): T => schema.parse(value);
  const allTables = [
    db.meta,
    db.decks,
    db.presets,
    db.notes,
    db.cards,
    db.reviewLogs,
    db.sessions,
    db.sources,
    db.links,
    db.glossaries,
    db.glossaryEntries,
    db.exams,
    db.dayPlans,
    db.media,
    db.mediaBlobs,
    db.mediaUploads,
    db.fieldClocks,
    db.outbox,
    db.syncQuarantine,
  ];
  // the ledger is created below; `rw` flushes it inside the transaction (HLC, outbox counter)
  let flushLedger: () => Promise<void> = () => Promise.resolve();
  const rw = <R>(fn: () => Promise<R>): Promise<R> =>
    db
      .transaction('rw', allTables, async () => {
        const r = await fn();
        await flushLedger();
        return r;
      })
      .catch((e: unknown) => {
        throw translateError(e);
      });
  const roAll = <R>(fn: () => Promise<R>): Promise<R> => db.transaction('r', allTables, fn);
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
    if (!v) throw new KarteiError('not_found', `not found: ${id}`);
    return v;
  };

  async function patchEntity<T extends { id: string; deletedAt: string | null }>(
    t: SyncedTable,
    table: Table<T, string>,
    schema: Parser<T>,
    id: Id,
    patch: object,
  ): Promise<T> {
    ledger.prefetch(t, id);
    const before = await need(table, id);
    const next = check(schema, { ...before, ...patch, updatedAt: now() });
    // issued together: keeps the transaction short (see ledger `stampMany`)
    await Promise.all([table.put(next), ledger.stamp(t, before, next)]);
    return next;
  }

  /** Makes the note's cards match the specs; must run inside a transaction. */
  async function reconcile(note: Note, specs: readonly CardSpec[]): Promise<Card[]> {
    const t = now();
    const existing = await db.cards.where('noteId').equals(note.id).toArray();
    const byId = new Map(existing.map((c) => [c.id, c]));
    const wanted = new Set<Id>();
    let tail: string | null = null;
    for (const spec of specs) {
      const id = cardIdFor(note.id, spec.key);
      wanted.add(id);
      const cur = byId.get(id);
      if (cur) {
        if (cur.deletedAt !== null || cur.ordinal !== spec.ordinal) {
          const upd = check(CardSchema, {
            ...cur,
            ordinal: spec.ordinal,
            deletedAt: null,
            updatedAt: t,
          });
          await db.cards.put(upd);
          await ledger.stamp('cards', cur, upd);
        }
        continue;
      }
      // last position via the `position` index (schema version 2): no table scan
      tail ??= (await db.cards.orderBy('position').last())?.position ?? null;
      tail = positionBetween(tail, null);
      const created = check(CardSchema, {
        id,
        noteId: note.id,
        ordinal: spec.ordinal,
        position: tail,
        schedule: { ...NEW_SCHEDULE },
        suspended: false,
        createdAt: t,
        updatedAt: t,
        deletedAt: null,
      });
      await db.cards.add(created);
      await ledger.stamp('cards', undefined, created);
    }
    for (const c of existing) {
      if (c.deletedAt === null && !wanted.has(c.id)) {
        const gone = check(CardSchema, { ...c, deletedAt: t, updatedAt: t });
        await db.cards.put(gone);
        await ledger.stamp('cards', c, gone);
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
    const nextNotes = notes.map((n) => deletedNote(n, t));
    await db.notes.bulkPut(nextNotes);
    await ledger.stampMany(
      'notes',
      notes.map((before, i) => ({ before, after: nextNotes[i]! })),
    );
    // outgoing links go with the note; incoming ones stay (ADR 0019 section 1)
    const links = (await byIndex(db.links, 'fromNoteId', noteIds)).filter(
      (l) => l.deletedAt === null,
    );
    const nextLinks = links.map((l) => ({ ...l, deletedAt: t, updatedAt: t }));
    await db.links.bulkPut(nextLinks);
    await ledger.stampMany(
      'links',
      links.map((before, i) => ({ before, after: nextLinks[i]! })),
    );
    const cards = (await byIndex(db.cards, 'noteId', noteIds)).filter((c) => c.deletedAt === null);
    const nextCards = cards.map((c) => ({ ...c, deletedAt: t, updatedAt: t }));
    await db.cards.bulkPut(nextCards);
    await ledger.stampMany(
      'cards',
      cards.map((before, i) => ({ before, after: nextCards[i]! })),
    );
  }

  async function readUser(): Promise<UserSettings> {
    const row = await db.meta.get(USER_KEY);
    if (row) return check(UserSettingsSchema, row.value);
    return { ...DEFAULT_USER_SETTINGS, updatedAt: '1970-01-01T00:00:00.000Z' };
  }

  const ledger = createLedger({
    db,
    nowMs: () => clock().getTime(),
    readUser: () => readUser(),
    writeUser: async (user) => {
      await db.meta.put({ key: USER_KEY, value: user });
    },
    newCardSchedule: () => ({ ...NEW_SCHEDULE }),
    appVersion: o.appVersion ?? 'dev',
    rw,
    ro: roAll,
  });
  flushLedger = () => ledger.flush();

  /** Create, update and soft delete of a synced table; stamping happens in the same transaction. */
  function simpleRepo<T extends { id: string; deletedAt: string | null }>(
    t: SyncedTable,
    table: Table<T, string>,
    schema: Parser<T>,
  ) {
    return {
      list: (): Promise<T[]> =>
        table.toArray().then((rows) => rows.filter((r) => r.deletedAt === null)),
      get: (id: Id): Promise<T | undefined> => table.get(id).then(alive),
      create: (input: object & { id?: Id }): Promise<T> =>
        rw(async () => {
          const at = now();
          const rec = check(schema, {
            ...input,
            id: input.id ?? newId(),
            createdAt: at,
            updatedAt: at,
            deletedAt: null,
          });
          await table.add(rec);
          await ledger.stamp(t, undefined, rec);
          return rec;
        }),
      update: (id: Id, patch: object): Promise<T> =>
        rw(() => patchEntity(t, table, schema, id, patch)),
      softDelete: (id: Id): Promise<void> =>
        rw(async () => {
          await patchEntity(t, table, schema, id, { deletedAt: now() });
        }),
    };
  }

  /** Live plans of one date, or of all dates (ADR 0019 section 1). */
  const livePlans = (date?: string): Promise<DayPlan[]> =>
    (date === undefined
      ? db.dayPlans.toArray()
      : db.dayPlans.where('date').equals(date).toArray()
    ).then((rows) => rows.filter((p) => p.deletedAt === null));
  /** Newest `updatedAt` wins per date, ties go to the larger id. */
  const resolvePlans = (plans: readonly DayPlan[]): DayPlan[] => {
    const best = new Map<string, DayPlan>();
    for (const p of plans) {
      const cur = best.get(p.date);
      if (!cur || (p.updatedAt === cur.updatedAt ? p.id > cur.id : p.updatedAt > cur.updatedAt))
        best.set(p.date, p);
    }
    return [...best.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  };
  const resolvedPlanFor = (date: string): Promise<DayPlan | undefined> =>
    livePlans(date).then((rows) => resolvePlans(rows)[0]);

  const glossaries = simpleRepo('glossaries', db.glossaries, GlossarySchema);
  const glossaryEntries = simpleRepo('glossaryEntries', db.glossaryEntries, GlossaryEntrySchema);
  const links = simpleRepo('links', db.links, LinkSchema);
  const exams = simpleRepo('exams', db.exams, ExamSchema);
  const dayPlanBase = simpleRepo('dayPlans', db.dayPlans, DayPlanSchema);

  const raw: Omit<KarteiStore, 'importWriter' | 'exportReader'> = {
    sync: ledger.repo,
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
          await ledger.stamp('decks', undefined, deck);
          return deck;
        }),
      update: (id, patch) => rw(() => patchEntity('decks', db.decks, DeckSchema, id, patch)),
      move: (id, parentId, position) =>
        rw(async () => {
          const decks = await liveDecks();
          if (!decks.some((d) => d.id === id))
            throw new KarteiError('not_found', `not found: ${id}`);
          if (!canMoveDeck(decks, id, parentId)) {
            throw new Error('cannot move a deck into its own subtree');
          }
          return patchEntity('decks', db.decks, DeckSchema, id, { parentId, position });
        }),
      softDelete: (id) =>
        rw(async () => {
          const decks = await liveDecks();
          const ids = descendantIds(buildDeckTree(decks), id);
          if (ids.length === 0) throw new KarteiError('not_found', `not found: ${id}`);
          const t = now();
          const set = new Set(ids);
          const hit = decks.filter((d) => set.has(d.id));
          // Notes first, also in the outbox: a device that pulls between two packets must not take
          // the notes still to come for new ones (`reviveDecksInUse`).
          const noteIds = (await byIndex(db.notes, 'deckId', ids)).map((n) => n.id);
          await softDeleteNotes(noteIds, t);
          const nextDecks = hit.map((d) => ({ ...d, deletedAt: t, updatedAt: t }));
          await db.decks.bulkPut(nextDecks);
          await ledger.stampMany(
            'decks',
            hit.map((before, i) => ({ before, after: nextDecks[i]! })),
          );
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
          await ledger.stamp('presets', undefined, preset);
          return preset;
        }),
      update: (id, patch) => rw(() => patchEntity('presets', db.presets, PresetSchema, id, patch)),
      softDelete: (id) =>
        rw(async () => {
          await patchEntity('presets', db.presets, PresetSchema, id, { deletedAt: now() });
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
          await ledger.stamp('notes', undefined, note);
          return { note, cards: await reconcile(note, specs) };
        }),
      update: (id, patch, specs) =>
        rw(async () => {
          const note = await patchEntity('notes', db.notes, NoteSchema, id, patch);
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
      update: (id, patch) => rw(() => patchEntity('cards', db.cards, CardSchema, id, patch)),
      setSchedule: (id, schedule) =>
        rw(() => patchEntity('cards', db.cards, CardSchema, id, { schedule })),
    },
    reviews: {
      listByCard: (cardId) => db.reviewLogs.where('cardId').equals(cardId).toArray(),
      listSince: async (atIso) =>
        (await db.reviewLogs.where('at').aboveOrEqual(atIso).toArray()).sort((a, b) =>
          a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1,
        ),
      firstAtAfter: async (since) => {
        const first = await (since === null
          ? db.reviewLogs.orderBy('at').first()
          : db.reviewLogs.where('at').above(since).first());
        return first?.at ?? null;
      },
      listBySession: async (sessionId) =>
        (await db.reviewLogs.where('sessionId').equals(sessionId).toArray()).sort((a, b) =>
          a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1,
        ),
      record: (log, after, expectedBefore) =>
        rw(async () => {
          const entry = check(ReviewLogSchema, log);
          // same id, other content: a bug or id collision; nothing is written (ADR 0008)
          const known = await db.reviewLogs.get(entry.id);
          if (known && !reviewLogEquals(known, entry)) {
            throw new KarteiError('conflict', 'review log id exists with different content');
          }
          const card = await db.cards.get(entry.cardId);
          if (!card) return 'gone' as const;
          // the log is the source of truth: appended once (idempotent over id), even if stale
          const fresh = known === undefined;
          if (fresh) {
            await db.reviewLogs.add(entry);
            await ledger.stampLogs([entry]);
          }
          const note = await db.notes.get(card.noteId);
          if (card.deletedAt !== null || !note || note.deletedAt !== null) return 'gone' as const;
          if (scheduleEquals(card.schedule, expectedBefore)) {
            const next = check(CardSchema, { ...card, schedule: after, updatedAt: now() });
            await db.cards.put(next);
            await ledger.stamp('cards', card, next);
            return 'ok' as const;
          }
          // a retry after the state was already applied is not stale
          return !fresh && scheduleEquals(card.schedule, after)
            ? ('ok' as const)
            : ('stale' as const);
        }),
    },
    sessions: {
      get: (rootDeckId) => db.sessions.get(rootDeckId),
      put: async (record) => {
        await db.sessions.put(check(StoredSessionSchema, record));
      },
      delete: (rootDeckId) => db.sessions.delete(rootDeckId),
    },
    glossaries: {
      ...glossaries,
      softDelete: (id) =>
        rw(async () => {
          await need(db.glossaries, id);
          const t = now();
          await patchEntity('glossaries', db.glossaries, GlossarySchema, id, { deletedAt: t });
          const entries = (
            await db.glossaryEntries.where('glossaryId').equals(id).toArray()
          ).filter((e) => e.deletedAt === null);
          const next = entries.map((e) => ({ ...e, deletedAt: t, updatedAt: t }));
          await db.glossaryEntries.bulkPut(next);
          await ledger.stampMany(
            'glossaryEntries',
            entries.map((before, i) => ({ before, after: next[i]! })),
          );
        }),
    },
    glossaryEntries: {
      ...glossaryEntries,
      listByGlossary: (glossaryId) =>
        byIndex(db.glossaryEntries, 'glossaryId', [glossaryId]).then((rows) =>
          rows.filter((e) => e.deletedAt === null),
        ),
      listByGlossaries: (glossaryIds) =>
        byIndex(db.glossaryEntries, 'glossaryId', glossaryIds).then((rows) =>
          rows.filter((e) => e.deletedAt === null),
        ),
    },
    links: {
      ...links,
      listFrom: (noteId) =>
        byIndex(db.links, 'fromNoteId', [noteId]).then((rows) =>
          rows.filter((l) => l.deletedAt === null),
        ),
      listTo: (noteId) =>
        byIndex(db.links, 'to.noteId', [noteId]).then((rows) =>
          rows.filter((l) => l.deletedAt === null),
        ),
      listToDeck: (deckId) =>
        byIndex(db.links, 'to.deckId', [deckId]).then((rows) =>
          rows.filter((l) => l.deletedAt === null),
        ),
      listToTag: (tag) =>
        byIndex(db.links, 'to.tag', [tag]).then((rows) => rows.filter((l) => l.deletedAt === null)),
    },
    exams,
    dayPlans: {
      list: () => livePlans().then(resolvePlans),
      get: dayPlanBase.get,
      listRange: (from, to) =>
        livePlans().then((rows) =>
          resolvePlans(rows).filter((p) => p.date >= from && p.date <= to),
        ),
      getForDate: (date) => resolvedPlanFor(date),
      create: (input) =>
        rw(async () => {
          const cur = await resolvedPlanFor(input.date);
          if (!cur) return dayPlanBase.create(input);
          return patchEntity('dayPlans', db.dayPlans, DayPlanSchema, cur.id, {
            kind: input.kind,
            minutes: input.minutes,
          });
        }),
      update: (id, patch) =>
        rw(async () => {
          const known = await need(db.dayPlans, id);
          const target = (await resolvedPlanFor(known.date)) ?? known;
          return patchEntity('dayPlans', db.dayPlans, DayPlanSchema, target.id, patch);
        }),
      softDelete: (id) =>
        rw(async () => {
          const known = await need(db.dayPlans, id);
          const t = now();
          const same = await livePlans(known.date);
          const next = same.map((p) => ({ ...p, deletedAt: t, updatedAt: t }));
          await db.dayPlans.bulkPut(next);
          await ledger.stampMany(
            'dayPlans',
            same.map((before, i) => ({ before, after: next[i]! })),
          );
        }),
    },
    sources: {
      list: () => db.sources.toArray().then((rows) => rows.filter((s) => s.deletedAt === null)),
      get: (id) => db.sources.get(id).then(alive),
      create: (input) =>
        rw(async () => {
          const t = now();
          const source = check(SourceSchema, {
            ...input,
            id: input.id ?? newId(),
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          await db.sources.add(source);
          await ledger.stamp('sources', undefined, source);
          return source;
        }),
      update: (id, patch) => rw(() => patchEntity('sources', db.sources, SourceSchema, id, patch)),
      softDelete: (id) =>
        rw(async () => {
          await patchEntity('sources', db.sources, SourceSchema, id, { deletedAt: now() });
        }),
    },
    media: {
      get: (id) => db.media.get(id).then(alive),
      getBlob: (id) => db.mediaBlobs.get(id).then((row) => row?.blob),
      list: () => db.media.toArray().then((rows) => rows.filter((m) => m.deletedAt === null)),
      put: (meta, blob) =>
        rw(async () => {
          // idempotent over id: the first record and blob win, nothing is overwritten
          const known = await db.media.get(meta.id);
          if (known) return known;
          const t = now();
          const record = check(MediaSchema, {
            ...meta,
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          });
          await db.media.add(record);
          await db.mediaBlobs.put({ id: record.id, blob: blob as Blob, hash: record.hash });
          await db.mediaUploads.put(uploadEntry(record.hash, record.id, 'pending'));
          await ledger.stamp('media', undefined, record);
          return record;
        }),
      getBlobHash: (id) => db.mediaBlobs.get(id).then((row) => row?.hash),
      putBlob: (id, hash, blob) =>
        rw(async () => {
          const rec = await db.media.get(id);
          if (!rec || rec.hash !== hash) return 'stale' as const;
          const row = await db.mediaBlobs.get(id);
          if (row && row.hash === hash) return 'unchanged' as const;
          await db.mediaBlobs.put({ id, blob: blob as Blob, hash });
          await db.mediaUploads.put(uploadEntry(hash, id, 'done'));
          return 'stored' as const;
        }),
      listMissingBlobs: (limit) =>
        roAll(async () => {
          const out: Array<{ id: Id; hash: string }> = [];
          for (const m of await db.media.toArray()) {
            if (out.length >= limit) break;
            if (m.deletedAt !== null) continue;
            const ids = await db.mediaBlobs.where('hash').equals(m.hash).primaryKeys();
            if (!ids.includes(m.id)) out.push({ id: m.id, hash: m.hash });
          }
          return out;
        }),
      listDueUploads: (at, limit) =>
        db.mediaUploads
          .where('[state+nextAttemptAt]')
          .between(['pending', Dexie.minKey], ['pending', at], true, true)
          .limit(limit)
          .toArray()
          .then((rows) => rows.map((u) => ({ hash: u.hash, mediaId: u.mediaId }))),
      markUploaded: (hashes) =>
        rw(async () => {
          const rows = await db.mediaUploads.bulkGet([...hashes]);
          await db.mediaUploads.bulkPut(
            rows.flatMap((u) => (u ? [{ ...u, state: 'done' as const }] : [])),
          );
        }),
      markUploadRetry: (hash, nextAttemptAt, error) =>
        rw(async () => {
          const u = await db.mediaUploads.get(hash);
          if (u) {
            await db.mediaUploads.put({
              ...u,
              state: 'pending',
              attempts: u.attempts + 1,
              nextAttemptAt,
              lastError: error,
            });
          }
        }),
      markUploadFailed: (hash, error) =>
        rw(async () => {
          const u = await db.mediaUploads.get(hash);
          if (u) {
            await db.mediaUploads.put({
              ...u,
              state: 'failed',
              attempts: u.attempts + 1,
              lastError: error,
            });
          }
        }),
      enqueueAllUploads: () =>
        rw(async () => {
          const entries: MediaUploadEntry[] = [];
          await db.mediaBlobs.toCollection().each((row: MediaBlobRow) => {
            if (row.hash) entries.push(uploadEntry(row.hash, row.id, 'pending'));
          });
          await db.mediaUploads.bulkPut(entries);
        }),
      getUpload: (hash) => db.mediaUploads.get(hash),
    },
    settings: {
      getUser: () => ro(() => readUser()),
      updateUser: (patch) =>
        rw(async () => {
          const before = await readUser();
          const next = check(UserSettingsSchema, { ...before, ...patch, updatedAt: now() });
          await db.meta.put({ key: USER_KEY, value: next });
          await ledger.stamp('settings', before, next);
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
      getLastBackupAt: () =>
        ro(async () => {
          const row = await db.meta.get(LAST_BACKUP_KEY);
          return typeof row?.value === 'string' ? row.value : null;
        }),
      setLastBackupAt: (at) =>
        rw(async () => {
          await db.meta.put({ key: LAST_BACKUP_KEY, value: check(IsoDateTimeSchema, at) });
        }),
      getLastImportReport: () =>
        ro(async () => {
          const row = await db.meta.get(LAST_IMPORT_REPORT_KEY);
          return row?.value && typeof row.value === 'object'
            ? (row.value as Record<string, unknown>)
            : null;
        }),
      setLastImportReport: (report) =>
        rw(async () => {
          await db.meta.put({
            key: LAST_IMPORT_REPORT_KEY,
            value: parseImportReportRecord(report),
          });
        }),
    },
    live: <T>(query: () => Promise<T>): Subscribable<T> => ({
      subscribe(observer) {
        const sub = liveQuery(query).subscribe({
          next: (v) => observer.next(v),
          error: (e: unknown) => observer.error?.(translateError(e)),
        });
        return { unsubscribe: () => sub.unsubscribe() };
      },
    }),
    onFatal: (listener) => {
      fatalListeners.add(listener);
      return () => void fatalListeners.delete(listener);
    },
    close: () => db.close(),
  };

  const importWriter: ImportWriter = {
    findNotes: ({ externalIds, ids }) =>
      byEquals(db.notes, 'externalId', externalIds).then((byExt) =>
        db.notes.bulkGet([...ids]).then((byId) => {
          const seen = new Map<Id, Note>();
          for (const n of [...byExt, ...byId]) if (n) seen.set(n.id, n);
          return [...seen.values()];
        }),
      ),
    findDecks: (ids) =>
      db.decks.bulkGet([...ids]).then((rows) => rows.filter((d): d is Deck => d !== undefined)),
    findPresets: (ids) =>
      db.presets.bulkGet([...ids]).then((rows) => rows.filter((p): p is Preset => p !== undefined)),
    findSources: (ids) =>
      db.sources.bulkGet([...ids]).then((rows) => rows.filter((s): s is Source => s !== undefined)),
    findGlossaries: async (ids) =>
      (await db.glossaries.bulkGet([...ids])).flatMap((g) => (g ? [g] : [])),
    findGlossaryEntries: async (ids) =>
      (await db.glossaryEntries.bulkGet([...ids])).flatMap((e) => (e ? [e] : [])),
    findLinks: async (ids) => (await db.links.bulkGet([...ids])).flatMap((l) => (l ? [l] : [])),
    listLinksByNotes: (noteIds) => byEquals(db.links, 'fromNoteId', noteIds),
    findExams: async (ids) => (await db.exams.bulkGet([...ids])).flatMap((x) => (x ? [x] : [])),
    findDayPlans: (dates) => byEquals(db.dayPlans, 'date', dates),
    findLogIds: async (ids) =>
      (await db.reviewLogs.bulkGet([...ids])).flatMap((l) => (l ? [l.id] : [])),
    lastCardPosition: async () => (await db.cards.orderBy('position').last())?.position ?? null,
    listCardsByNotes: (noteIds) => byEquals(db.cards, 'noteId', noteIds),
    listLogsByCards: (cardIds) => byEquals(db.reviewLogs, 'cardId', cardIds),
    listNotesByDecks: async (deckIds) =>
      (await byEquals(db.notes, 'deckId', deckIds)).filter((n) => n.deletedAt === null),
    softDeleteNotes: (noteIds) => rw(() => softDeleteNotes(noteIds, now())),
    commit: (batch) => {
      // validation first, outside the transaction: a bad record writes nothing
      let b: ImportBatch;
      try {
        b = parseImportBatch(batch);
      } catch (e) {
        return Dexie.Promise.reject(toKarteiError(e));
      }
      return rw(async () => {
        const upsert = async <T extends { id: string }>(
          t: SyncedTable,
          table: Table<T, string>,
          rows: readonly T[] | undefined,
        ): Promise<void> => {
          if (!rows || rows.length === 0) return;
          const before = await table.bulkGet(rows.map((r) => r.id));
          await table.bulkPut([...rows]);
          await ledger.stampMany(
            t,
            rows.map((after, i) => ({
              before: before[i],
              after,
              contentTime: contentTimeOf(b, after.id),
            })),
          );
        };
        await upsert('presets', db.presets, b.presets);
        await upsert('sources', db.sources, b.sources);
        await upsert('decks', db.decks, b.decks);
        await upsert('notes', db.notes, b.notes);
        await upsert('cards', db.cards, b.cards);
        await upsert('glossaries', db.glossaries, b.glossaries);
        await upsert('glossaryEntries', db.glossaryEntries, b.glossaryEntries);
        await upsert('links', db.links, b.links);
        await upsert('exams', db.exams, b.exams);
        await upsert('dayPlans', db.dayPlans, b.dayPlans);
        let logsAdded = 0;
        let logsSkipped = 0;
        if (b.logs) {
          const known = await db.reviewLogs.bulkGet(b.logs.map((l) => l.id));
          const fresh = new Map<Id, ReviewLog>();
          b.logs.forEach((l, i) => {
            if (known[i] !== undefined || fresh.has(l.id)) logsSkipped++;
            else fresh.set(l.id, l);
          });
          await db.reviewLogs.bulkAdd([...fresh.values()]);
          await ledger.stampLogs([...fresh.values()]);
          logsAdded = fresh.size;
        }
        if (b.settings) {
          const before = await readUser();
          await db.meta.put({ key: USER_KEY, value: b.settings });
          await ledger.stampMany('settings', [
            { before, after: b.settings, contentTime: contentTimeOf(b, SETTINGS_RECORD_ID) },
          ]);
        }
        return { logsAdded, logsSkipped };
      });
    },
  };

  const exportReader: ExportReader = {
    pageNotes: (after, limit) =>
      (after === null ? db.notes.toCollection() : db.notes.where(':id').above(after))
        .limit(limit)
        .toArray(),
    pageLogs: (after, limit) => {
      if (after === null) return db.reviewLogs.orderBy('at').limit(limit).toArray();
      // index order is (at, primary key); logs at the cursor's instant come first, filtered by id
      return db.reviewLogs
        .where('at')
        .equals(after.at)
        .toArray()
        .then((same) => {
          const rest = same.filter((l) => l.id > after.id).sort(compareLogs);
          if (rest.length >= limit) return rest.slice(0, limit);
          return db.reviewLogs
            .where('at')
            .above(after.at)
            .limit(limit - rest.length)
            .toArray()
            .then((later) => [...rest, ...later]);
        });
    },
    listCardsByNotes: (noteIds) => byEquals(db.cards, 'noteId', noteIds),
    listDecks: () => db.decks.toArray(),
    listPresets: () => db.presets.toArray(),
    listSources: () => db.sources.toArray(),
    listMedia: () => db.media.toArray(),
  };

  const store: KarteiStore = {
    ...raw,
    importWriter: guarded(importWriter),
    exportReader: guarded(exportReader),
    decks: guarded(raw.decks),
    presets: guarded(raw.presets),
    notes: guarded(raw.notes),
    cards: guarded(raw.cards),
    reviews: guarded(raw.reviews),
    settings: guarded(raw.settings),
    sessions: guarded(raw.sessions),
    sources: guarded(raw.sources),
    glossaries: guarded(raw.glossaries),
    glossaryEntries: guarded(raw.glossaryEntries),
    links: guarded(raw.links),
    exams: guarded(raw.exams),
    dayPlans: guarded(raw.dayPlans),
    media: guarded(raw.media),
    sync: guarded(raw.sync),
  };
  await store.settings.getDeviceId();
  return store;
}
