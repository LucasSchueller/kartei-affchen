import type { KarteiError } from './errors.js';
import type { Id, IsoDateTime } from './schema/common.js';
import type { SyncRepository } from './sync-ledger.js';
import type {
  Card,
  CardSchedule,
  DayPlan,
  Deck,
  Exam,
  Glossary,
  GlossaryEntry,
  Link,
  Media,
  Note,
  Preset,
  ReviewLog,
  Source,
  StoredSession,
  UserSettings,
} from './schema/entities.js';

const SCHEDULE_FIELDS = [
  'due',
  'lastReview',
  'stability',
  'difficulty',
  'state',
  'status',
  'reps',
  'lapses',
  'scheduledDays',
  'learningStep',
] as const satisfies readonly (keyof CardSchedule)[];

/** Equality used by `reviews.record` for `expectedBefore`: all known schedule fields. */
export function scheduleEquals(a: CardSchedule, b: CardSchedule): boolean {
  return SCHEDULE_FIELDS.every((k) => a[k] === b[k]);
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => [k, canonical(x)]),
    );
  }
  return v;
}

/** Deep equality of two review logs (key order and `undefined` fields do not matter). */
export function reviewLogEquals(a: ReviewLog, b: ReviewLog): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** Managed by the store: never part of an input or patch. */
type Managed = 'id' | 'createdAt' | 'updatedAt' | 'deletedAt';

/** Fields to change; unknown fields of stored objects are preserved (ADR 0005). */
export type Patch<T> = Partial<OmitKnown<T, Managed>>;

/** Omit that keeps the known keys of loose (index-signature) schema types. */
export type OmitKnown<T, K extends PropertyKey> = {
  [P in keyof T as string extends P ? never : P extends K ? never : P]: T[P];
};

/** Input for creation; `id` optional (store generates a UUIDv7). */
export type NewEntity<T, Optional extends keyof T = never> = OmitKnown<T, Managed | Optional> &
  Partial<Pick<T, Optional>> & { id?: Id };

export interface Subscribable<T> {
  subscribe(o: { next(v: T): void; error?(e: unknown): void }): { unsubscribe(): void };
}

/** Card to keep for a note, from `generateCards` of the card type. */
export interface CardSpec {
  ordinal: number;
  key: string;
}

/** Lists return live (not soft-deleted) objects; `get` returns undefined if missing or deleted. */
export interface DeckRepository {
  list(): Promise<Deck[]>;
  get(id: Id): Promise<Deck | undefined>;
  /** `position` optional: appended after the last sibling. */
  create(input: NewEntity<Deck, 'position' | 'presetId' | 'archived'>): Promise<Deck>;
  /** parentId and position change only via `move`. */
  update(id: Id, patch: Omit<Patch<Deck>, 'parentId' | 'position'>): Promise<Deck>;
  /** Changes parentId and position of exactly this deck; rejects moves into the own subtree. */
  move(id: Id, parentId: Id | null, position: string): Promise<Deck>;
  /** Cascades to sub-decks, notes and cards in one transaction. */
  softDelete(id: Id): Promise<void>;
}

export interface PresetRepository {
  list(): Promise<Preset[]>;
  get(id: Id): Promise<Preset | undefined>;
  create(input: NewEntity<Preset>): Promise<Preset>;
  update(id: Id, patch: Patch<Preset>): Promise<Preset>;
  softDelete(id: Id): Promise<void>;
}

export interface NoteWithCards {
  note: Note;
  cards: Card[];
}

export interface NoteRepository {
  get(id: Id): Promise<Note | undefined>;
  listByDecks(deckIds: readonly Id[]): Promise<Note[]>;
  /** Creates the note and one card per spec (id = cardIdFor(noteId, key)). */
  create(
    input: NewEntity<Note, 'extra' | 'annotation'>,
    cardSpecs: readonly CardSpec[],
  ): Promise<NoteWithCards>;
  /** Reconciles cards: creates new ones, soft-deletes dropped ones, restores reappearing ones. */
  update(id: Id, patch: Patch<Note>, cardSpecs: readonly CardSpec[]): Promise<NoteWithCards>;
  /** Cascades to the note's cards. */
  softDelete(id: Id): Promise<void>;
}

export interface CardRepository {
  get(id: Id): Promise<Card | undefined>;
  listByNotes(noteIds: readonly Id[]): Promise<Card[]>;
  /** Not for `schedule` (use setSchedule) or `noteId`/`ordinal`. */
  update(id: Id, patch: Omit<Patch<Card>, 'schedule' | 'noteId' | 'ordinal'>): Promise<Card>;
  setSchedule(id: Id, schedule: CardSchedule): Promise<Card>;
}

export interface ReviewLogRepository {
  listByCard(cardId: Id): Promise<ReviewLog[]>;
  /** Logs with `at` >= atIso, ascending by (at, id). */
  listSince(atIso: IsoDateTime): Promise<ReviewLog[]>;
  /**
   * `at` of the earliest log strictly after `since` (the earliest of all if `since` is null), null
   * if there is none. One index lookup; used to tell cheaply whether reviews happened since the
   * last backup.
   */
  firstAtAfter(since: IsoDateTime | null): Promise<IsoDateTime | null>;
  /** Logs of one study session, ascending by (at, id). */
  listBySession(sessionId: Id): Promise<ReviewLog[]>;
  /**
   * Atomically appends the log (always: logs are the source of truth) and, if the stored
   * schedule still equals `expectedBefore` according to `scheduleEquals` (all known schedule
   * fields, times compared as strings; unknown fields are ignored), sets the card schedule to
   * `after` and returns 'ok'. Otherwise the card stays unchanged and 'stale' is returned; the
   * caller then recomputes the schedule from all logs and writes it with `cards.setSchedule`.
   * Compare-and-set, so two tabs reviewing the same card cannot both overwrite the state.
   *
   * Idempotent over `log.id` (ADR 0008): a log that already exists with the same content is not
   * appended again; the same id with different content writes nothing and throws
   * `KarteiError('conflict')` (compare with `reviewLogEquals`). Never
   * throws for a missing card: if the card exists (even soft-deleted) the log is appended, and
   * 'gone' is returned if the card or its note is deleted; if the card does not exist at all,
   * nothing is written and 'gone' is returned.
   */
  record(
    log: ReviewLog,
    after: CardSchedule,
    expectedBefore: CardSchedule,
  ): Promise<'ok' | 'stale' | 'gone'>;
}

/** One record per root deck, local only, not synced (ADR 0008). Unknown fields are preserved. */
export interface SessionRepository {
  get(rootDeckId: Id): Promise<StoredSession | undefined>;
  put(record: StoredSession): Promise<void>;
  delete(rootDeckId: Id): Promise<void>;
}

export interface SettingsRepository {
  getUser(): Promise<UserSettings>;
  updateUser(patch: Partial<Omit<UserSettings, 'updatedAt'>>): Promise<UserSettings>;
  /** UUIDv7, created on first call and stored locally. */
  getDeviceId(): Promise<Id>;
  /** Time of the last backup file made on this device (`meta.lastBackupAt`), null if never. */
  getLastBackupAt(): Promise<IsoDateTime | null>;
  /** Records a finished backup; device-local, not part of backups or sync (ADR 0016 section 6). */
  setLastBackupAt(at: IsoDateTime): Promise<void>;
  /**
   * The report of the last import run (`meta.lastImportReport`), null if none. Numbers only, never
   * content; the shape belongs to the import worker (ADR 0015 section 10). Device-local.
   */
  getLastImportReport(): Promise<Record<string, unknown> | null>;
  /** Replaces the last import report; must be a plain object. Not part of backups or sync. */
  setLastImportReport(report: Record<string, unknown>): Promise<void>;
}

/**
 * Minimal blob shape so the core needs no DOM types. Storage and web pass real `Blob`s
 * (which satisfy this interface) and get them back from `getBlob`.
 */
export interface BlobLike {
  readonly size: number;
  readonly type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface SourceRepository {
  list(): Promise<Source[]>;
  get(id: Id): Promise<Source | undefined>;
  create(input: NewEntity<Source>): Promise<Source>;
  update(id: Id, patch: Patch<Source>): Promise<Source>;
  softDelete(id: Id): Promise<void>;
}

/** Same shape as `SourceRepository`; update and softDelete of an unknown or deleted id reject. */
export interface GlossaryRepository {
  list(): Promise<Glossary[]>;
  get(id: Id): Promise<Glossary | undefined>;
  create(input: NewEntity<Glossary>): Promise<Glossary>;
  update(id: Id, patch: Patch<Glossary>): Promise<Glossary>;
  /** Cascades to the glossary's entries in one transaction (ADR 0019 section 1). */
  softDelete(id: Id): Promise<void>;
}

export interface GlossaryEntryRepository {
  list(): Promise<GlossaryEntry[]>;
  get(id: Id): Promise<GlossaryEntry | undefined>;
  listByGlossary(glossaryId: Id): Promise<GlossaryEntry[]>;
  listByGlossaries(glossaryIds: readonly Id[]): Promise<GlossaryEntry[]>;
  create(input: NewEntity<GlossaryEntry>): Promise<GlossaryEntry>;
  update(id: Id, patch: Patch<GlossaryEntry>): Promise<GlossaryEntry>;
  softDelete(id: Id): Promise<void>;
}

/**
 * Only the direction the user linked is stored; back references are read with `listTo*`
 * (ADR 0019 section 3). `listTo*` does not filter by the state of the source note: incoming links
 * of deleted notes are filtered by the caller when displaying.
 */
export interface LinkRepository {
  list(): Promise<Link[]>;
  get(id: Id): Promise<Link | undefined>;
  /** Outgoing links of a note. */
  listFrom(noteId: Id): Promise<Link[]>;
  /** Links that target this note (back references). */
  listTo(noteId: Id): Promise<Link[]>;
  listToDeck(deckId: Id): Promise<Link[]>;
  listToTag(tag: string): Promise<Link[]>;
  create(input: NewEntity<Link>): Promise<Link>;
  update(id: Id, patch: Patch<Link>): Promise<Link>;
  softDelete(id: Id): Promise<void>;
}

export interface ExamRepository {
  list(): Promise<Exam[]>;
  get(id: Id): Promise<Exam | undefined>;
  create(input: NewEntity<Exam>): Promise<Exam>;
  update(id: Id, patch: Patch<Exam>): Promise<Exam>;
  softDelete(id: Id): Promise<void>;
}

/**
 * One live record per date is the rule, but two devices may create one each offline. Reads pick,
 * per date, the live record with the newest `updatedAt` (ties: larger `id`); `create` and
 * `update` write into that record instead of adding another (ADR 0019 section 1).
 */
export interface DayPlanRepository {
  /** One resolved record per date, ascending by date. */
  list(): Promise<DayPlan[]>;
  /** By record id; a record that lost the per-date resolution is still returned. */
  get(id: Id): Promise<DayPlan | undefined>;
  /** Resolved records with `fromDate <= date <= toDate` (YYYY-MM-DD), ascending by date. */
  listRange(fromDate: string, toDate: string): Promise<DayPlan[]>;
  getForDate(date: string): Promise<DayPlan | undefined>;
  /** Writes into the resolved record of `input.date` if there is one, else creates it. */
  create(input: NewEntity<DayPlan>): Promise<DayPlan>;
  /** Writes into the resolved record of the date of record `id` (not necessarily `id`). */
  update(id: Id, patch: Omit<Patch<DayPlan>, 'date'>): Promise<DayPlan>;
  /** Soft-deletes every live record of the date of record `id`, so no older duplicate resurfaces. */
  softDelete(id: Id): Promise<void>;
}

export interface MediaRepository {
  get(id: Id): Promise<Media | undefined>;
  getBlob(id: Id): Promise<BlobLike | undefined>;
  /**
   * Idempotent over `id` (ADR 0010): an existing record (and blob) is kept and returned
   * unchanged, also if the new blob differs. Metadata and blob are written in one transaction.
   * There is no delete in M3; orphans are collected by a later job.
   */
  put(meta: NewEntity<Media> & { id: Id }, blob: BlobLike): Promise<Media>;
  list(): Promise<Media[]>;
  /** Hash of the locally stored blob, undefined when there is no blob (ADR 0018 section 6). */
  getBlobHash(id: Id): Promise<string | undefined>;
  /**
   * Stores or replaces the blob of an existing record, only if `hash` equals the record's
   * current hash (`stale` otherwise, also for an unknown record). `unchanged` if the same blob
   * is already there. A stored blob counts as uploaded (it came from the server).
   */
  putBlob(id: Id, hash: string, blob: BlobLike): Promise<'stored' | 'unchanged' | 'stale'>;
  /** Live records whose blob is missing or has another hash than the record (after a merge). */
  listMissingBlobs(limit: number): Promise<Array<{ id: Id; hash: string }>>;
  /**
   * Upload queue, one entry per blob hash (ADR 0018 section 6). `put` enqueues as `pending`;
   * imports store media through `put`. Pending entries whose `nextAttemptAt` (ms) is due, oldest
   * attempt time first.
   */
  listDueUploads(now: number, limit: number): Promise<Array<{ hash: string; mediaId: Id }>>;
  markUploaded(hashes: readonly string[]): Promise<void>;
  /** Keeps the entry `pending`, counts the attempt and schedules the next one. */
  markUploadRetry(hash: string, nextAttemptAt: number, error: string): Promise<void>;
  /** Final failure; the entry is not offered again until `enqueueAllUploads`. */
  markUploadFailed(hash: string, error: MediaUploadError): Promise<void>;
  /** Sets every local blob back to `pending` (daily reconciliation, restore from device). */
  enqueueAllUploads(): Promise<void>;
  /** State of the upload queue for one hash, for display and tests. */
  getUpload(hash: string): Promise<MediaUploadEntry | undefined>;
}

/** Final upload errors (ADR 0018 section 6). */
export type MediaUploadError =
  'file_too_large' | 'quota_exceeded' | 'unsupported_media_type' | 'hash_mismatch';

export interface MediaUploadEntry {
  hash: string;
  mediaId: Id;
  state: 'pending' | 'done' | 'failed';
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

/** Complete records for one import transaction (ADR 0016 section 7). */
export interface ImportBatch {
  presets?: Preset[];
  sources?: Source[];
  decks?: Deck[];
  notes?: Note[];
  cards?: Card[];
  logs?: ReviewLog[];
  settings?: UserSettings;
  /** ADR 0019 section 9; upserted by id like notes. */
  glossaries?: Glossary[];
  glossaryEntries?: GlossaryEntry[];
  links?: Link[];
  exams?: Exam[];
  dayPlans?: DayPlan[];
  /**
   * When the file's content of a record was last changed, by record id (settings: their fixed id).
   * If given, records new to this device get field clocks of that time, or of the oldest possible
   * one for ids that are missing here, so an import never overwrites newer changes made on another
   * device. Without it everything counts as changed now.
   */
  contentTimes?: Readonly<Record<Id, IsoDateTime>>;
}

/**
 * Write and lookup path for imports (ADR 0016 section 7). Contains no import rules: keys,
 * reconcile and assignment live in the import core. All lookups include soft-deleted records.
 */
export interface ImportWriter {
  /** Notes with one of these external ids or ids (indexed lookups, no table scan). */
  findNotes(q: { externalIds: readonly string[]; ids: readonly Id[] }): Promise<Note[]>;
  findDecks(ids: readonly Id[]): Promise<Deck[]>;
  /** Presets and sources with these ids, including soft-deleted ones. */
  findPresets(ids: readonly Id[]): Promise<Preset[]>;
  findSources(ids: readonly Id[]): Promise<Source[]>;
  /** Glossaries, entries, links and exams with these ids, including soft-deleted ones. */
  findGlossaries(ids: readonly Id[]): Promise<Glossary[]>;
  findGlossaryEntries(ids: readonly Id[]): Promise<GlossaryEntry[]>;
  findLinks(ids: readonly Id[]): Promise<Link[]>;
  /** Outgoing links of these notes, including soft-deleted ones. */
  listLinksByNotes(noteIds: readonly Id[]): Promise<Link[]>;
  findExams(ids: readonly Id[]): Promise<Exam[]>;
  /** All day plan records (soft-deleted included) of these dates (YYYY-MM-DD). */
  findDayPlans(dates: readonly string[]): Promise<DayPlan[]>;
  /** Which of these log ids exist already (for any card). */
  findLogIds(ids: readonly Id[]): Promise<Id[]>;
  /** Largest card position of all cards (soft-deleted included), null if there are none. */
  lastCardPosition(): Promise<string | null>;
  listCardsByNotes(noteIds: readonly Id[]): Promise<Card[]>;
  listLogsByCards(cardIds: readonly Id[]): Promise<ReviewLog[]>;
  /** Live notes of these decks (not of their sub-decks); for an import that replaces a deck. */
  listNotesByDecks(deckIds: readonly Id[]): Promise<Note[]>;
  /**
   * Soft-deletes these notes with their cards and outgoing links in one transaction, like
   * `NoteRepository.softDelete`. Unknown and already deleted ids are ignored.
   */
  softDeleteNotes(noteIds: readonly Id[]): Promise<void>;
  /**
   * One transaction, all or nothing: validates every record with the core schemas first
   * (`KarteiError('validation')`, nothing written), then upserts presets, sources, decks, notes
   * and cards by id with their timestamps and `deletedAt` verbatim, appends the logs whose id is
   * absent (an existing id is skipped, never compared or overwritten; the first of equal ids in
   * the batch wins) and replaces the user settings if given. A storage failure such as
   * `storage_quota` leaves nothing of the batch behind.
   */
  commit(batch: ImportBatch): Promise<{ logsAdded: number; logsSkipped: number }>;
}

/** Cursor of `ExportReader.pageLogs`: the last log of the previous page. */
export interface LogCursor {
  at: IsoDateTime;
  id: Id;
}

/**
 * Read path for exports. Everything includes soft-deleted records, because a backup keeps them.
 * Notes and logs come in pages, so an export never holds all of them at once.
 */
export interface ExportReader {
  /** Notes ascending by id, starting after `after`. */
  pageNotes(after: Id | null, limit: number): Promise<Note[]>;
  /** Logs ascending by (at, id), starting after the cursor; each log appears exactly once. */
  pageLogs(after: LogCursor | null, limit: number): Promise<ReviewLog[]>;
  listCardsByNotes(noteIds: readonly Id[]): Promise<Card[]>;
  listDecks(): Promise<Deck[]>;
  listPresets(): Promise<Preset[]>;
  listSources(): Promise<Source[]>;
  listMedia(): Promise<Media[]>;
}

export interface KarteiStore {
  decks: DeckRepository;
  presets: PresetRepository;
  notes: NoteRepository;
  cards: CardRepository;
  reviews: ReviewLogRepository;
  settings: SettingsRepository;
  sessions: SessionRepository;
  sources: SourceRepository;
  glossaries: GlossaryRepository;
  glossaryEntries: GlossaryEntryRepository;
  links: LinkRepository;
  exams: ExamRepository;
  dayPlans: DayPlanRepository;
  media: MediaRepository;
  importWriter: ImportWriter;
  exportReader: ExportReader;
  /**
   * Sync bookkeeping (ADR 0017 section 2): field clocks, outbox, remote merge. Every write path
   * of the store stamps in its own transaction, callers do not change.
   */
  sync: SyncRepository;
  /** Reports fatal storage errors (e.g. 'version_change'); returns the unsubscribe function. */
  onFatal(listener: (e: KarteiError) => void): () => void;
  /** Re-runs the query after relevant writes (also from other tabs) and emits the result. */
  live<T>(query: () => Promise<T>): Subscribable<T>;
  close(): void;
}
