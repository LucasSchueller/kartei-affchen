import { SETTINGS_RECORD_ID, type SyncedTable } from '@kartei/sync-protocol';
import { createMemorySync } from './memory-sync.js';
import type { SyncRepository } from '../sync-ledger.js';
import { KarteiError, toKarteiError } from '../errors.js';
import { cardIdFor, newId } from '../ids.js';
import { contentTimeOf, parseImportBatch, parseImportReportRecord } from '../importBatch.js';
import { deletedNote } from '../schema/entities.js';
import { canMoveDeck, descendantIds, buildDeckTree } from '../tree.js';
import { positionBetween } from '../positions.js';
import {
  reviewLogEquals,
  scheduleEquals,
  type BlobLike,
  type CardSpec,
  type KarteiStore,
  type MediaUploadEntry,
  type Subscribable,
} from '../repository.js';
import {
  DEFAULT_USER_SETTINGS,
  StoredSessionSchema,
  UserSettingsSchema,
  type Card,
  type DayPlan,
  type Deck,
  type Exam,
  type Glossary,
  type GlossaryEntry,
  type Link,
  type Media,
  type Note,
  type Source,
  type Preset,
} from '../schema/entities.js';
import type { ReviewLog, StoredSession, UserSettings } from '../schema/entities.js';
import { IsoDateTimeSchema, type Id } from '../schema/common.js';

const NEW_SCHEDULE = {
  due: '2000-01-01T00:00:00.000Z',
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

/**
 * In-memory reference implementation of KarteiStore: validates the contract suite itself
 * and serves as test double for UI code. Not durable, no cross-tab behaviour.
 */
export function createMemoryStore(
  clock: () => Date = () => new Date(),
  options: { appVersion?: string } = {},
): KarteiStore & { sync: SyncRepository } {
  let tick = 0;
  // strictly increasing timestamps, so "updatedAt rises" holds even within one millisecond
  const now = (): string => new Date(Math.max(clock().getTime(), 0) + tick++).toISOString();
  const decks = new Map<Id, Deck>();
  const presets = new Map<Id, Preset>();
  const notes = new Map<Id, Note>();
  const cards = new Map<Id, Card>();
  const logs = new Map<Id, ReviewLog>();
  const sessions = new Map<Id, StoredSession>();
  const sources = new Map<Id, Source>();
  const glossaries = new Map<Id, Glossary>();
  const glossaryEntries = new Map<Id, GlossaryEntry>();
  const links = new Map<Id, Link>();
  const exams = new Map<Id, Exam>();
  const dayPlans = new Map<Id, DayPlan>();
  const media = new Map<Id, Media>();
  const mediaBlobs = new Map<Id, BlobLike>();
  const blobHashes = new Map<Id, string>();
  const uploads = new Map<string, MediaUploadEntry>();
  const enqueueUpload = (hash: string, mediaId: Id, state: 'pending' | 'done'): void => {
    uploads.set(hash, { hash, mediaId, state, attempts: 0, nextAttemptAt: 0 });
  };
  const fatal = new Set<(e: KarteiError) => void>();
  // Epoch like in the Dexie store: these settings were never saved.
  let user: UserSettings = { ...DEFAULT_USER_SETTINGS, updatedAt: new Date(0).toISOString() };
  let deviceId: Id | undefined;
  let lastBackupAt: string | null = null;
  let lastImportReport: Record<string, unknown> | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => listeners.forEach((l) => l());
  type Rec = Record<string, unknown>;
  const tableMap = (t: SyncedTable): Map<Id, Rec> | undefined =>
    ({
      decks,
      presets,
      notes,
      cards,
      sources,
      links,
      glossaries,
      glossaryEntries,
      exams,
      dayPlans,
      media,
    })[t as 'decks'];
  const { ledger, repo: syncRepo } = createMemorySync({
    get: (t, id) =>
      t === 'settings'
        ? id === SETTINGS_RECORD_ID
          ? { ...user }
          : undefined
        : tableMap(t)?.get(id),
    put: (t, record) => {
      if (t === 'settings') user = record as UserSettings;
      else tableMap(t)?.set(record.id as Id, record);
    },
    remove: (t, id) => void tableMap(t)?.delete(id),
    all: (t) => (t === 'settings' ? [{ ...user }] : [...(tableMap(t)?.values() ?? [])]),
    logs,
    deviceId: () => (deviceId ??= newId()),
    now: () => clock().getTime(),
    changed,
    newCardSchedule: () => ({ ...NEW_SCHEDULE }),
    appVersion: options.appVersion ?? 'memory',
  });
  /** Stores a record and stamps field clocks and outbox (ADR 0017 section 2). */
  const put = <T extends object>(
    t: SyncedTable,
    m: Map<Id, T>,
    id: Id,
    v: T,
    contentTime?: string | null,
  ): void => {
    ledger.stamp(t, m.get(id), v, contentTime);
    m.set(id, v);
  };
  const live = <T extends { deletedAt: string | null }>(m: Map<Id, T>): T[] =>
    [...m.values()].filter((x) => x.deletedAt === null);
  const need = <T extends { deletedAt: string | null }>(m: Map<Id, T>, id: Id): T => {
    const v = m.get(id);
    if (!v || v.deletedAt !== null) throw new KarteiError('not_found', `not found: ${id}`);
    return v;
  };
  const getLive = <T extends { deletedAt: string | null }>(m: Map<Id, T>, id: Id) => {
    const v = m.get(id);
    return v && v.deletedAt === null ? v : undefined;
  };

  /** Create/update/delete shared by the plain repositories (the `sources` pattern). */
  type Stamped = { id: Id; createdAt: string; updatedAt: string; deletedAt: string | null };
  function simpleCreate<T extends Stamped>(
    t: SyncedTable,
    m: Map<Id, T>,
    input: object & { id?: Id },
  ): T {
    const at = now();
    const v = { ...input, id: input.id ?? newId(), createdAt: at, updatedAt: at, deletedAt: null };
    put(t, m, v.id, v as unknown as T);
    changed();
    return v as unknown as T;
  }
  function simpleUpdate<T extends Stamped>(
    t: SyncedTable,
    m: Map<Id, T>,
    id: Id,
    patch: object,
  ): Promise<T> {
    const cur = getLive(m, id);
    if (!cur) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
    const next = { ...cur, ...patch, updatedAt: now() };
    put(t, m, id, next);
    changed();
    return Promise.resolve(next);
  }
  function simpleDelete<T extends Stamped>(t: SyncedTable, m: Map<Id, T>, id: Id): Promise<void> {
    const cur = getLive(m, id);
    if (!cur) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
    const at = now();
    put(t, m, id, { ...cur, deletedAt: at, updatedAt: at });
    changed();
    return Promise.resolve();
  }
  /** Newest `updatedAt` wins per date, ties go to the larger id (ADR 0019 section 1). */
  const planWins = (a: DayPlan, b: DayPlan): boolean =>
    a.updatedAt === b.updatedAt ? a.id > b.id : a.updatedAt > b.updatedAt;
  const resolvedPlans = (): DayPlan[] => {
    const best = new Map<string, DayPlan>();
    for (const p of live(dayPlans)) {
      const cur = best.get(p.date);
      if (!cur || planWins(p, cur)) best.set(p.date, p);
    }
    return [...best.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  };
  const resolvedPlanFor = (date: string): DayPlan | undefined =>
    resolvedPlans().find((p) => p.date === date);

  function reconcile(note: Note, specs: readonly CardSpec[]): Card[] {
    const t = now();
    const wanted = new Set<Id>();
    for (const spec of specs) {
      const id = cardIdFor(note.id, spec.key);
      wanted.add(id);
      const existing = cards.get(id);
      if (existing) {
        if (existing.deletedAt !== null)
          put('cards', cards, id, { ...existing, deletedAt: null, updatedAt: t });
      } else {
        const last =
          [...cards.values()]
            .map((c) => c.position)
            .sort()
            .pop() ?? null;
        put('cards', cards, id, {
          id,
          noteId: note.id,
          ordinal: spec.ordinal,
          position: positionBetween(last, null),
          schedule: { ...NEW_SCHEDULE },
          suspended: false,
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        });
      }
    }
    for (const c of cards.values()) {
      if (c.noteId === note.id && c.deletedAt === null && !wanted.has(c.id)) {
        put('cards', cards, c.id, { ...c, deletedAt: t, updatedAt: t });
      }
    }
    return live(cards).filter((c) => c.noteId === note.id);
  }

  const store: KarteiStore & { sync: SyncRepository } = {
    sync: syncRepo,
    decks: {
      list: () => Promise.resolve(live(decks)),
      get: (id) => Promise.resolve(getLive(decks, id)),
      create: (input) => {
        const t = now();
        const siblings = live(decks).filter((d) => d.parentId === input.parentId);
        const last =
          siblings
            .map((d) => d.position)
            .sort()
            .pop() ?? null;
        const deck: Deck = {
          archived: false,
          presetId: null,
          ...input,
          id: input.id ?? newId(),
          position: input.position ?? positionBetween(last, null),
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        };
        put('decks', decks, deck.id, deck);
        changed();
        return Promise.resolve(deck);
      },
      update: (id, patch) => {
        const next = { ...need(decks, id), ...patch, updatedAt: now() };
        put('decks', decks, id, next);
        changed();
        return Promise.resolve(next);
      },
      move: (id, parentId, position) => {
        const cur = need(decks, id);
        if (!canMoveDeck(live(decks), id, parentId)) {
          return Promise.reject(new Error('cannot move a deck into its own subtree'));
        }
        const next = { ...cur, parentId, position, updatedAt: now() };
        put('decks', decks, id, next);
        changed();
        return Promise.resolve(next);
      },
      softDelete: (id) => {
        const ids = new Set(descendantIds(buildDeckTree(live(decks)), id));
        const t = now();
        for (const n of live(notes)) {
          if (!ids.has(n.deckId)) continue;
          put('notes', notes, n.id, deletedNote(n, t));
          for (const c of live(cards)) {
            if (c.noteId === n.id) put('cards', cards, c.id, { ...c, deletedAt: t, updatedAt: t });
          }
          for (const l of live(links)) {
            if (l.fromNoteId === n.id)
              put('links', links, l.id, { ...l, deletedAt: t, updatedAt: t });
          }
        }
        for (const d of live(decks))
          if (ids.has(d.id)) put('decks', decks, d.id, { ...d, deletedAt: t, updatedAt: t });
        changed();
        return Promise.resolve();
      },
    },
    presets: {
      list: () => Promise.resolve(live(presets)),
      get: (id) => Promise.resolve(getLive(presets, id)),
      create: (input) => {
        const t = now();
        const p: Preset = {
          ...input,
          id: input.id ?? newId(),
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        };
        put('presets', presets, p.id, p);
        changed();
        return Promise.resolve(p);
      },
      update: (id, patch) => {
        const next = { ...need(presets, id), ...patch, updatedAt: now() };
        put('presets', presets, id, next);
        changed();
        return Promise.resolve(next);
      },
      softDelete: (id) => {
        const t = now();
        put('presets', presets, id, { ...need(presets, id), deletedAt: t, updatedAt: t });
        changed();
        return Promise.resolve();
      },
    },
    notes: {
      get: (id) => Promise.resolve(getLive(notes, id)),
      listByDecks: (deckIds) =>
        Promise.resolve(live(notes).filter((n) => deckIds.includes(n.deckId))),
      create: (input, specs) => {
        const t = now();
        const note: Note = {
          ...input,
          id: input.id ?? newId(),
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        };
        put('notes', notes, note.id, note);
        const result = { note, cards: reconcile(note, specs) };
        changed();
        return Promise.resolve(result);
      },
      update: (id, patch, specs) => {
        const note = { ...need(notes, id), ...patch, updatedAt: now() };
        put('notes', notes, id, note);
        const result = { note, cards: reconcile(note, specs) };
        changed();
        return Promise.resolve(result);
      },
      softDelete: (id) => {
        const t = now();
        put('notes', notes, id, deletedNote(need(notes, id), t));
        for (const c of live(cards)) {
          if (c.noteId === id) put('cards', cards, c.id, { ...c, deletedAt: t, updatedAt: t });
        }
        // outgoing links go with the note; incoming ones stay (ADR 0019 section 1)
        for (const l of live(links)) {
          if (l.fromNoteId === id) put('links', links, l.id, { ...l, deletedAt: t, updatedAt: t });
        }
        changed();
        return Promise.resolve();
      },
    },
    cards: {
      get: (id) => Promise.resolve(getLive(cards, id)),
      listByNotes: (noteIds) =>
        Promise.resolve(live(cards).filter((c) => noteIds.includes(c.noteId))),
      update: (id, patch) => {
        const next = { ...need(cards, id), ...patch, updatedAt: now() };
        put('cards', cards, id, next);
        changed();
        return Promise.resolve(next);
      },
      setSchedule: (id, schedule) => {
        const next = { ...need(cards, id), schedule, updatedAt: now() };
        put('cards', cards, id, next);
        changed();
        return Promise.resolve(next);
      },
    },
    reviews: {
      listByCard: (cardId) =>
        Promise.resolve([...logs.values()].filter((l) => l.cardId === cardId)),
      listSince: (at) =>
        Promise.resolve(
          [...logs.values()]
            .filter((l) => l.at >= at)
            .sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1)),
        ),
      firstAtAfter: (since) => {
        let best: string | null = null;
        for (const l of logs.values()) {
          if ((since === null || l.at > since) && (best === null || l.at < best)) best = l.at;
        }
        return Promise.resolve(best);
      },
      listBySession: (sessionId) =>
        Promise.resolve(
          [...logs.values()]
            .filter((l) => l.sessionId === sessionId)
            .sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1)),
        ),
      record: (log, after, expectedBefore) => {
        const known = logs.get(log.id);
        if (known && !reviewLogEquals(known, log)) {
          return Promise.reject(
            new KarteiError('conflict', 'review log id exists with different content'),
          );
        }
        const card = cards.get(log.cardId);
        if (!card) return Promise.resolve('gone' as const);
        const fresh = !logs.has(log.id);
        if (fresh) {
          logs.set(log.id, log);
          ledger.stampLog(log);
        }
        const note = notes.get(card.noteId);
        if (card.deletedAt !== null || !note || note.deletedAt !== null) {
          if (fresh) changed();
          return Promise.resolve('gone' as const);
        }
        if (scheduleEquals(card.schedule, expectedBefore)) {
          put('cards', cards, card.id, { ...card, schedule: after, updatedAt: now() });
          changed();
          return Promise.resolve('ok' as const);
        }
        if (fresh) changed();
        // a retry after the state was already applied is not stale
        const applied = !fresh && scheduleEquals(card.schedule, after);
        return Promise.resolve(applied ? ('ok' as const) : ('stale' as const));
      },
    },
    sessions: {
      get: (id) => Promise.resolve(sessions.get(id)),
      put: (r) => {
        const parsed = StoredSessionSchema.safeParse(r);
        if (!parsed.success) return Promise.reject(parsed.error);
        const v = parsed.data;
        sessions.set(v.rootDeckId, v);
        changed();
        return Promise.resolve();
      },
      delete: (id) => {
        sessions.delete(id);
        changed();
        return Promise.resolve();
      },
    },
    sources: {
      list: () => Promise.resolve(live(sources)),
      get: (id) => Promise.resolve(getLive(sources, id)),
      create: (input) => {
        const t = now();
        const s: Source = {
          ...input,
          id: input.id ?? newId(),
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
        };
        put('sources', sources, s.id, s);
        changed();
        return Promise.resolve(s);
      },
      update: (id, patch) => {
        const cur = getLive(sources, id);
        if (!cur) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
        const next = { ...cur, ...patch, updatedAt: now() };
        put('sources', sources, id, next);
        changed();
        return Promise.resolve(next);
      },
      softDelete: (id) => {
        const cur = getLive(sources, id);
        if (!cur) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
        const t = now();
        put('sources', sources, id, { ...cur, deletedAt: t, updatedAt: t });
        changed();
        return Promise.resolve();
      },
    },
    glossaries: {
      list: () => Promise.resolve(live(glossaries)),
      get: (id) => Promise.resolve(getLive(glossaries, id)),
      create: (input) => Promise.resolve(simpleCreate('glossaries', glossaries, input)),
      update: (id, patch) => simpleUpdate('glossaries', glossaries, id, patch),
      softDelete: (id) => {
        const cur = getLive(glossaries, id);
        if (!cur) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
        const t = now();
        put('glossaries', glossaries, id, { ...cur, deletedAt: t, updatedAt: t });
        for (const e of live(glossaryEntries)) {
          if (e.glossaryId === id)
            put('glossaryEntries', glossaryEntries, e.id, { ...e, deletedAt: t, updatedAt: t });
        }
        changed();
        return Promise.resolve();
      },
    },
    glossaryEntries: {
      list: () => Promise.resolve(live(glossaryEntries)),
      get: (id) => Promise.resolve(getLive(glossaryEntries, id)),
      listByGlossary: (gid) =>
        Promise.resolve(live(glossaryEntries).filter((e) => e.glossaryId === gid)),
      listByGlossaries: (gids) =>
        Promise.resolve(live(glossaryEntries).filter((e) => gids.includes(e.glossaryId))),
      create: (input) => Promise.resolve(simpleCreate('glossaryEntries', glossaryEntries, input)),
      update: (id, patch) => simpleUpdate('glossaryEntries', glossaryEntries, id, patch),
      softDelete: (id) => simpleDelete('glossaryEntries', glossaryEntries, id),
    },
    links: {
      list: () => Promise.resolve(live(links)),
      get: (id) => Promise.resolve(getLive(links, id)),
      listFrom: (noteId) => Promise.resolve(live(links).filter((l) => l.fromNoteId === noteId)),
      listTo: (noteId) => Promise.resolve(live(links).filter((l) => l.to.noteId === noteId)),
      listToDeck: (deckId) => Promise.resolve(live(links).filter((l) => l.to.deckId === deckId)),
      listToTag: (tag) => Promise.resolve(live(links).filter((l) => l.to.tag === tag)),
      create: (input) => Promise.resolve(simpleCreate('links', links, input)),
      update: (id, patch) => simpleUpdate('links', links, id, patch),
      softDelete: (id) => simpleDelete('links', links, id),
    },
    exams: {
      list: () => Promise.resolve(live(exams)),
      get: (id) => Promise.resolve(getLive(exams, id)),
      create: (input) => Promise.resolve(simpleCreate('exams', exams, input)),
      update: (id, patch) => simpleUpdate('exams', exams, id, patch),
      softDelete: (id) => simpleDelete('exams', exams, id),
    },
    dayPlans: {
      list: () => Promise.resolve(resolvedPlans()),
      get: (id) => Promise.resolve(getLive(dayPlans, id)),
      listRange: (from, to) =>
        Promise.resolve(resolvedPlans().filter((p) => p.date >= from && p.date <= to)),
      getForDate: (date) => Promise.resolve(resolvedPlanFor(date)),
      create: (input) => {
        const cur = resolvedPlanFor(input.date);
        if (!cur) return Promise.resolve(simpleCreate('dayPlans', dayPlans, input));
        const next = { ...cur, kind: input.kind, minutes: input.minutes, updatedAt: now() };
        put('dayPlans', dayPlans, cur.id, next);
        changed();
        return Promise.resolve(next);
      },
      update: (id, patch) => {
        const known = getLive(dayPlans, id);
        if (!known) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
        const target = resolvedPlanFor(known.date) ?? known;
        const next = { ...target, ...patch, updatedAt: now() };
        put('dayPlans', dayPlans, target.id, next);
        changed();
        return Promise.resolve(next);
      },
      softDelete: (id) => {
        const known = getLive(dayPlans, id);
        if (!known) return Promise.reject(new KarteiError('not_found', `not found: ${id}`));
        const t = now();
        for (const p of live(dayPlans)) {
          if (p.date === known.date)
            put('dayPlans', dayPlans, p.id, { ...p, deletedAt: t, updatedAt: t });
        }
        changed();
        return Promise.resolve();
      },
    },
    media: {
      get: (id) => Promise.resolve(getLive(media, id)),
      getBlob: (id) => Promise.resolve(mediaBlobs.get(id)),
      list: () => Promise.resolve(live(media)),
      put: (meta, blob) => {
        const known = media.get(meta.id);
        if (known) return Promise.resolve(known);
        const t = now();
        const m: Media = { ...meta, createdAt: t, updatedAt: t, deletedAt: null };
        put('media', media, m.id, m);
        mediaBlobs.set(m.id, blob);
        blobHashes.set(m.id, m.hash);
        enqueueUpload(m.hash, m.id, 'pending');
        changed();
        return Promise.resolve(m);
      },
      getBlobHash: (id) => Promise.resolve(blobHashes.get(id)),
      putBlob: (id, hash, blob) => {
        const rec = media.get(id);
        if (!rec || rec.hash !== hash) return Promise.resolve('stale' as const);
        if (blobHashes.get(id) === hash && mediaBlobs.has(id)) {
          return Promise.resolve('unchanged' as const);
        }
        mediaBlobs.set(id, blob);
        blobHashes.set(id, hash);
        enqueueUpload(hash, id, 'done');
        changed();
        return Promise.resolve('stored' as const);
      },
      listMissingBlobs: (limit) =>
        Promise.resolve(
          live(media)
            .filter((m) => blobHashes.get(m.id) !== m.hash)
            .slice(0, limit)
            .map((m) => ({ id: m.id, hash: m.hash })),
        ),
      listDueUploads: (at, limit) =>
        Promise.resolve(
          [...uploads.values()]
            .filter((u) => u.state === 'pending' && u.nextAttemptAt <= at)
            .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt)
            .slice(0, limit)
            .map((u) => ({ hash: u.hash, mediaId: u.mediaId })),
        ),
      markUploaded: (hashes) => {
        for (const h of hashes) {
          const u = uploads.get(h);
          if (u) uploads.set(h, { ...u, state: 'done' });
        }
        return Promise.resolve();
      },
      markUploadRetry: (hash, nextAttemptAt, error) => {
        const u = uploads.get(hash);
        if (u) {
          uploads.set(hash, {
            ...u,
            state: 'pending',
            attempts: u.attempts + 1,
            nextAttemptAt,
            lastError: error,
          });
        }
        return Promise.resolve();
      },
      markUploadFailed: (hash, error) => {
        const u = uploads.get(hash);
        if (u)
          uploads.set(hash, { ...u, state: 'failed', attempts: u.attempts + 1, lastError: error });
        return Promise.resolve();
      },
      enqueueAllUploads: () => {
        for (const [id, hash] of blobHashes) enqueueUpload(hash, id, 'pending');
        return Promise.resolve();
      },
      getUpload: (hash) => Promise.resolve(uploads.get(hash)),
    },
    settings: {
      getUser: () => Promise.resolve(user),
      updateUser: (patch) => {
        return Promise.resolve().then(() => {
          const next = UserSettingsSchema.parse({ ...user, ...patch, updatedAt: now() });
          ledger.stamp('settings', user, next);
          user = next;
          changed();
          return user;
        });
      },
      getDeviceId: () => Promise.resolve((deviceId ??= newId())),
      getLastBackupAt: () => Promise.resolve(lastBackupAt),
      setLastBackupAt: (at) =>
        Promise.resolve().then(() => {
          lastBackupAt = IsoDateTimeSchema.parse(at);
          changed();
        }),
      getLastImportReport: () =>
        Promise.resolve(lastImportReport ? parseImportReportRecord(lastImportReport) : null),
      setLastImportReport: (report) =>
        Promise.resolve().then(() => {
          lastImportReport = parseImportReportRecord(report);
          changed();
        }),
    },
    importWriter: {
      findNotes: ({ externalIds, ids }) => {
        const ext = new Set(externalIds);
        const want = new Set(ids);
        return Promise.resolve(
          [...notes.values()].filter(
            (n) => want.has(n.id) || (n.externalId !== undefined && ext.has(n.externalId)),
          ),
        );
      },
      findDecks: (ids) => Promise.resolve(ids.flatMap((id) => decks.get(id) ?? [])),
      findPresets: (ids) => Promise.resolve(ids.flatMap((id) => presets.get(id) ?? [])),
      findSources: (ids) => Promise.resolve(ids.flatMap((id) => sources.get(id) ?? [])),
      findGlossaries: (ids) => Promise.resolve(ids.flatMap((id) => glossaries.get(id) ?? [])),
      findGlossaryEntries: (ids) =>
        Promise.resolve(ids.flatMap((id) => glossaryEntries.get(id) ?? [])),
      findLinks: (ids) => Promise.resolve(ids.flatMap((id) => links.get(id) ?? [])),
      listLinksByNotes: (noteIds) => {
        const want = new Set(noteIds);
        return Promise.resolve([...links.values()].filter((l) => want.has(l.fromNoteId)));
      },
      findExams: (ids) => Promise.resolve(ids.flatMap((id) => exams.get(id) ?? [])),
      findDayPlans: (dates) => {
        const want = new Set(dates);
        return Promise.resolve([...dayPlans.values()].filter((p) => want.has(p.date)));
      },
      findLogIds: (ids) => Promise.resolve(ids.filter((id) => logs.has(id))),
      lastCardPosition: () =>
        Promise.resolve(
          [...cards.values()]
            .map((c) => c.position)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
            .pop() ?? null,
        ),
      listCardsByNotes: (noteIds) => {
        const want = new Set(noteIds);
        return Promise.resolve([...cards.values()].filter((c) => want.has(c.noteId)));
      },
      listLogsByCards: (cardIds) => {
        const want = new Set(cardIds);
        return Promise.resolve([...logs.values()].filter((l) => want.has(l.cardId)));
      },
      listNotesByDecks: (deckIds) =>
        Promise.resolve(live(notes).filter((n) => deckIds.includes(n.deckId))),
      softDeleteNotes: (noteIds) => {
        const want = new Set(noteIds);
        const t = now();
        for (const n of live(notes))
          if (want.has(n.id)) put('notes', notes, n.id, deletedNote(n, t));
        for (const c of live(cards))
          if (want.has(c.noteId)) put('cards', cards, c.id, { ...c, deletedAt: t, updatedAt: t });
        for (const l of live(links))
          if (want.has(l.fromNoteId))
            put('links', links, l.id, { ...l, deletedAt: t, updatedAt: t });
        changed();
        return Promise.resolve();
      },
      commit: (batch) => {
        let parsed;
        try {
          parsed = parseImportBatch(batch);
        } catch (e) {
          return Promise.reject(toKarteiError(e));
        }
        // validated up front and map writes cannot fail: all or nothing
        const time = (id: Id) => contentTimeOf(parsed, id);
        for (const p of parsed.presets ?? []) put('presets', presets, p.id, p, time(p.id));
        for (const s of parsed.sources ?? []) put('sources', sources, s.id, s, time(s.id));
        for (const d of parsed.decks ?? []) put('decks', decks, d.id, d, time(d.id));
        for (const n of parsed.notes ?? []) put('notes', notes, n.id, n, time(n.id));
        for (const c of parsed.cards ?? []) put('cards', cards, c.id, c, time(c.id));
        for (const g of parsed.glossaries ?? []) put('glossaries', glossaries, g.id, g, time(g.id));
        for (const e of parsed.glossaryEntries ?? [])
          put('glossaryEntries', glossaryEntries, e.id, e, time(e.id));
        for (const l of parsed.links ?? []) put('links', links, l.id, l, time(l.id));
        for (const x of parsed.exams ?? []) put('exams', exams, x.id, x, time(x.id));
        for (const d of parsed.dayPlans ?? []) put('dayPlans', dayPlans, d.id, d, time(d.id));
        let logsAdded = 0;
        let logsSkipped = 0;
        for (const l of parsed.logs ?? []) {
          if (logs.has(l.id)) logsSkipped++;
          else {
            logs.set(l.id, l);
            ledger.stampLog(l);
            logsAdded++;
          }
        }
        if (parsed.settings) {
          ledger.stamp('settings', user, parsed.settings, time(SETTINGS_RECORD_ID));
          user = parsed.settings;
        }
        changed();
        return Promise.resolve({ logsAdded, logsSkipped });
      },
    },
    exportReader: {
      pageNotes: (after, limit) =>
        Promise.resolve(
          [...notes.values()]
            .filter((n) => after === null || n.id > after)
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, limit),
        ),
      pageLogs: (after, limit) =>
        Promise.resolve(
          [...logs.values()]
            .filter(
              (l) => after === null || l.at > after.at || (l.at === after.at && l.id > after.id),
            )
            .sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1))
            .slice(0, limit),
        ),
      listCardsByNotes: (noteIds) => {
        const want = new Set(noteIds);
        return Promise.resolve([...cards.values()].filter((c) => want.has(c.noteId)));
      },
      listDecks: () => Promise.resolve([...decks.values()]),
      listPresets: () => Promise.resolve([...presets.values()]),
      listSources: () => Promise.resolve([...sources.values()]),
      listMedia: () => Promise.resolve([...media.values()]),
    },
    live: <T>(query: () => Promise<T>): Subscribable<T> => ({
      subscribe(o) {
        const run = (): void => {
          query().then(
            (v) => o.next(v),
            (e: unknown) => o.error?.(e),
          );
        };
        listeners.add(run);
        run();
        return { unsubscribe: () => void listeners.delete(run) };
      },
    }),
    onFatal: (l) => {
      fatal.add(l);
      return () => void fatal.delete(l);
    },
    close: () => listeners.clear(),
  };
  return store;
}
