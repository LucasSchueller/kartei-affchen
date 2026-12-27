import {
  LOCAL_ONLY_FIELDS,
  SETTINGS_RECORD_ID,
  changedPaths,
  fieldMapValues,
  fromPaths,
  formatHlc,
  hlcFromIso,
  isRecordTooLarge,
  MAX_RECORD_BYTES,
  MAX_DRIFT_MS,
  parseHlc,
  mergeFields,
  toPaths,
  type ChangeRecord,
  type FieldMap,
  type Hlc,
  type Path,
  type SyncedTable,
} from '@kartei/sync-protocol';
import type { Id, IsoDateTime } from './schema/common.js';
import { positionBetween } from './positions.js';
import type { Deck, ReviewLog } from './schema/entities.js';

/** Table name used in the outbox; review logs travel on their own channel (ADR 0017 section 2). */
export type OutboxTable = SyncedTable | 'reviewLogs';

/** Field clocks of one record: path -> HLC. Paths absent from the record are removed fields. */
export type FieldClocks = Record<Path, Hlc>;

/** Local sync state, stored in `meta` under `sync.state` (ADR 0017 section 2). */
export interface SyncState {
  accountId: string | null;
  instanceId: string | null;
  cursor: number;
  lastPushSeq: number;
  clockOffsetMs: number;
  lastSuccessAt: IsoDateTime | null;
  status: 'idle' | 'dataLoss' | 'accountMismatch' | 'updateRequired';
  /**
   * Set before an initial, adopt or restore upload starts and cleared only after `uploadAll`
   * finished. While set, every cycle resumes the upload from `after` (null: from the start).
   * Absent in states written by older versions (additive).
   */
  fullUploadPending?: { after: ScanCursor | null } | null;
}

/** Identifies an outbox row at one revision; `ack` only removes rows still at `rev`. */
export interface OutboxMark {
  t: OutboxTable;
  id: Id;
  rev: number;
}

export interface RecordKey {
  t: SyncedTable;
  id: Id;
}

/** A record the server removed for good; `h` is the clock of its deletion (newer servers). */
export interface PurgedKey extends RecordKey {
  h?: Hlc | undefined;
}

/** Position of `scanAll`: the last item of the previous page. */
export interface ScanCursor {
  t: OutboxTable;
  id: Id;
}

/** Bookkeeping inside a write transaction; implemented by every store (ADR 0017 section 2). */
export interface SyncLedgerTx {
  /**
   * Field clocks and outbox for a written record. `before` is the stored record (undefined if
   * new). Nothing happens if no synced path changed (for example `cards.setSchedule`).
   */
  stamp(
    t: SyncedTable,
    before: object | undefined,
    after: object,
    contentTime?: IsoDateTime | null,
  ): void;
  /** Outbox entry for a newly stored review log (no field clocks). */
  stampLog(log: ReviewLog): void;
}

export interface SyncRepository {
  getState(): Promise<SyncState | null>;
  setState(s: SyncState): Promise<void>;
  /** Oldest outbox rows (at most `limit` changes and logs together) as message parts. */
  pending(
    limit: number,
  ): Promise<{ changes: ChangeRecord[]; logs: ReviewLog[]; marks: OutboxMark[] }>;
  /** Removes only rows whose `rev` still equals the mark. */
  ack(marks: readonly OutboxMark[]): Promise<void>;
  /**
   * Merges foreign changes without outbox entries and without re-stamping; observes every
   * remote HLC. `cardsToRecompute` lists locally present cards with new logs or newly arrived;
   * the caller recomputes `schedule` and writes it with `cards.setSchedule`. They are also put
   * into the recompute queue in the same transaction, so an app killed in between catches up.
   *
   * A purged record goes away, unless this device restored it after that deletion (see
   * `keepsPurged`): then it stays and is queued whole, which brings it back on the server.
   */
  applyRemote(
    changes: readonly ChangeRecord[],
    logs: readonly unknown[],
    purged: readonly PurgedKey[],
  ): Promise<{ cardsToRecompute: Id[]; quarantined: number }>;
  /** All records with clocks, then all logs, in pages (initial and restore upload). */
  scanAll(
    after: ScanCursor | null,
    limit: number,
  ): Promise<{ changes: ChangeRecord[]; logs: ReviewLog[]; next: ScanCursor | null }>;
  outboxSize(): Promise<number>;
  /** Deletes clocks, outbox, quarantine and sync state (the HLC stays monotonic). */
  reset(): Promise<void>;
  /**
   * Tries quarantined items again. `applied` counts the items that went through;
   * `cardsToRecompute` lists locally present cards whose logs or record arrived now (the caller
   * recomputes `schedule` as after `applyRemote`).
   */
  retryQuarantine(): Promise<{ applied: number; cardsToRecompute: Id[] }>;
  /** Marks (without payload) of every outbox row, oldest first. */
  outboxMarks(): Promise<OutboxMark[]>;
  /**
   * Re-stamps the field clocks of the rows' paths with one fresh HLC from the corrected clock
   * (value unchanged), for rows the server refused as `clockAhead` (ADR 0017 section 1). The
   * new HLC is the corrected device time with counter 0, deliberately not bound to the last HLC
   * (which may itself lie in the future).
   * Rows stay queued (their `rev` is bumped). Returns the number of restamped rows.
   */
  restamp(marks: readonly OutboxMark[]): Promise<number>;
  /**
   * Creates an outbox row (all paths) for each existing record that has none, so a refused
   * full-upload record is not lost and is sent again (`clockAhead` takes the restamp path). Review
   * logs have no paths. Existing rows stay.
   */
  ensureQueued(keys: ReadonlyArray<{ t: OutboxTable; id: Id }>): Promise<void>;
  /**
   * Finds records whose edits were never stamped (written by a rolled-back older image: no clock
   * row, or `updatedAt` newer than every field clock, see `hasStaleClocks`), stamps all their
   * paths with a fresh HLC and queues them. Scans every record, so call it rarely (engine start,
   * full uploads). Returns the number of repaired records.
   *
   * Also queues live records that are too big to sync with all their paths: version 0.4.0 dropped
   * them from the outbox, and shortened later only the edited fields would reach the server.
   */
  repairStaleClocks(): Promise<number>;
  /**
   * Brings back decks that are deleted (or gone for good) although live notes still belong to
   * them: another device deleted the deck without knowing these notes. The deck returns under its
   * own id with just those notes, so every device ends up with the same one; `goneName` names a
   * deck whose record no longer exists. Call it only after a complete pull. Returns their number.
   */
  reviveDecksInUse(goneName: string): Promise<number>;
  /** Remembers cards whose schedule recompute failed, so a later cycle retries them. */
  queueRecompute(ids: readonly Id[]): Promise<void>;
  /** Cards still waiting for a recompute (failed earlier); cards that vanished are dropped. */
  recomputeQueue(): Promise<Id[]>;
  /** Removes cards from the recompute queue after a successful recompute. */
  clearRecompute(ids: readonly Id[]): Promise<void>;
}

/** Id of a record of a synced table (the settings record has a fixed id). */
export function syncRecordId(t: SyncedTable, record: object): Id {
  return t === 'settings' ? SETTINGS_RECORD_ID : (record as { id: Id }).id;
}

/** Clocks for legacy data without a clock row: every path gets `updatedAt ?? createdAt`. */
export function deriveClocks(
  t: SyncedTable,
  record: object,
  deviceId: Id,
  offsetMs = 0,
): FieldClocks {
  const r = record as Record<string, unknown>;
  const iso = [r.updatedAt, r.createdAt].find((x): x is string => typeof x === 'string');
  const ms = iso === undefined ? Number.NaN : Date.parse(iso);
  // `offsetMs` moves raw device time to server time, so a skewed device does not stamp the future
  const h = hlcFromIso(
    // never before the epoch, an HLC has no negative time
    new Date(Number.isNaN(ms) ? 0 : Math.max(0, ms + offsetMs)).toISOString(),
    deviceId,
  );
  const out: FieldClocks = {};
  for (const p of Object.keys(toPaths(t, r))) out[p] = h;
  return out;
}

/** Clock for content that dates from `time` (null: unknown, older than everything), at most `now`. */
function contentClock(time: IsoDateTime | null, now: Hlc): Hlc {
  const { ms: nowMs, node } = parseHlc(now);
  const ms = time === null ? 0 : Date.parse(time);
  if (ms >= nowMs) return now;
  return formatHlc({ ms: Number.isNaN(ms) ? 0 : Math.max(0, ms), counter: 0, node });
}

/**
 * New clocks for a written record, or null if no synced path changed. `existing` are the stored
 * clocks (undefined: derived from `before`). Changed paths get one new HLC from `tick` (called only
 * if something changed), others keep theirs.
 * With `contentTime` (imports) the content of a record new to this device is only as recent as the
 * file says, so it never beats changes other devices made since (ADR 0017, Nachtrag).
 */
export function stampRecord(
  t: SyncedTable,
  before: object | undefined,
  after: object,
  existing: FieldClocks | undefined,
  tick: () => Hlc,
  deviceId: Id,
  contentTime?: IsoDateTime | null,
): { clocks: FieldClocks; paths: Path[] } | null {
  const b = before as Record<string, unknown> | undefined;
  const a = after as Record<string, unknown>;
  const paths = changedPaths(t, b, a);
  if (paths.length === 0) return null;
  const clocks: FieldClocks = { ...(existing ?? (b ? deriveClocks(t, b, deviceId) : {})) };
  const hlc = tick();
  const isNew = !existing && (!b || isUnsavedSettings(t, b));
  const content = contentTime !== undefined && isNew ? contentClock(contentTime, hlc) : hlc;
  for (const p of paths) clocks[p] = content;
  if (a.updatedAt !== undefined) clocks.updatedAt = content;
  // Bringing the record in is what the user does now: it also undoes an older deletion.
  if (isNew && a.deletedAt === null) clocks.deletedAt = hlc;
  return { clocks, paths };
}

/**
 * Wire form of a record: the given paths (default: every path with a clock or value). Paths
 * without a value become `del`. `updatedAt` rides along whenever anything is sent.
 */
export function buildChange(
  t: SyncedTable,
  record: object,
  clocks: FieldClocks,
  paths?: readonly Path[],
): ChangeRecord {
  const values = toPaths(t, record as Record<string, unknown>);
  const wanted = new Set(paths ?? [...Object.keys(values), ...Object.keys(clocks)]);
  if (wanted.size > 0 && 'updatedAt' in values) wanted.add('updatedAt');
  const f: ChangeRecord['f'] = {};
  for (const p of [...wanted].sort()) {
    const h = clocks[p];
    if (!h) continue;
    f[p] = p in values ? { h, v: values[p] } : { h, del: true };
  }
  return { t, id: syncRecordId(t, record), f };
}

/** True if the server cannot take the record because of its size: it stays on this device. */
export function isTooLargeToSync(t: SyncedTable, record: object): boolean {
  // Far from the limit even if every character takes three bytes and every path has a clock.
  if (JSON.stringify(record).length < MAX_RECORD_BYTES / 16) return false;
  const clocks = deriveClocks(t, record, '00000000-0000-4000-8000-000000000000');
  return isRecordTooLarge(buildChange(t, record, clocks));
}

/** True for a record that is not deleted and too big to sync (see `repairStaleClocks`). */
export function isLiveOversized(t: SyncedTable, record: object): boolean {
  return (record as { deletedAt?: unknown }).deletedAt === null && isTooLargeToSync(t, record);
}

/**
 * Merges a remote change into the local record. Returns the new record (local-only fields kept
 * from `local`), the new clocks and the changed paths. The caller validates the record.
 */
export function mergeRemote(
  t: SyncedTable,
  local: object | undefined,
  localClocks: FieldClocks | undefined,
  change: ChangeRecord,
  deviceId: Id,
): { record: Record<string, unknown>; clocks: FieldClocks; changed: Path[] } {
  const l = local as Record<string, unknown> | undefined;
  const clocks = localClocks ?? (l ? deriveClocks(t, l, deviceId) : {});
  const values = l ? toPaths(t, l) : {};
  const localMap: FieldMap = {};
  for (const [p, h] of Object.entries(clocks)) {
    localMap[p] = p in values ? { h, v: values[p] } : { h, del: true };
  }
  for (const [p, v] of Object.entries(values))
    localMap[p] ??= { h: hlcFromIso(new Date(0).toISOString(), deviceId), v };
  const localOnly = (LOCAL_ONLY_FIELDS as Record<string, readonly string[]>)[t] ?? [];
  // local-only fields (card.schedule) are never taken from the wire
  const remoteMap: FieldMap = Object.fromEntries(
    Object.entries(change.f).filter(([p]) => !localOnly.includes(p.split('/')[0]!)),
  );
  const { merged, changed } = mergeFields(localMap, remoteMap);
  const record = fromPaths(t, fieldMapValues(merged));
  for (const k of localOnly) if (l && k in l) record[k] = l[k];
  const newClocks: FieldClocks = {};
  for (const [p, fv] of Object.entries(merged)) newClocks[p] = fv.h;
  return { record, clocks: newClocks, changed };
}

/**
 * Decides whether the stored last HLC must be reset after a `clockAhead` restamp (ADR 0017
 * section 1). Returns `fresh` if `last` lies more than `MAX_DRIFT_MS` ahead of the corrected
 * time (it was issued while the device clock was wrong; without a reset every later stamp would
 * stay in the future and be refused again), otherwise `last` unchanged.
 *
 * Monotonicity: the HLC only needs to be monotonic relative to values that other devices can
 * still hold. Values more than `MAX_DRIFT_MS` in the future are ignored by `HlcClock.receive`
 * everywhere and were refused by the server, so lowering below them cannot reorder accepted
 * writes. A `last` within the drift window is kept, so ordinary restamps never move backwards.
 * Rows restamped with `fresh` already carry a newer clock than the refused ones.
 */
export function resetLastIfAhead(last: Hlc | null, fresh: Hlc): Hlc | null {
  if (!last) return last;
  return parseHlc(last).ms - parseHlc(fresh).ms > MAX_DRIFT_MS ? fresh : last;
}

/**
 * True if the record was changed after its field clocks were last written, which only happens
 * when an older image (without stamping) wrote it. `stampedUpdatedAt` is the `updatedAt` value
 * stored next to the clocks when they were written (local stamp or remote merge). It is compared
 * by equality only: `updatedAt` is the raw time of whichever device wrote the record, while HLCs
 * are offset-corrected, so any time comparison would flag records of skewed devices. Clock rows
 * from before this field existed (`undefined`) are never stale (conservative: no restamp).
 */
export function hasStaleClocks(record: object, stampedUpdatedAt: string | undefined): boolean {
  const iso = (record as Record<string, unknown>).updatedAt;
  if (typeof iso !== 'string' || stampedUpdatedAt === undefined) return false;
  return iso !== stampedUpdatedAt;
}

/** The `updatedAt` value to store with a clock row for `record` (undefined if it has none). */
export function stampedUpdatedAtOf(record: object): string | undefined {
  const iso = (record as Record<string, unknown>).updatedAt;
  return typeof iso === 'string' ? iso : undefined;
}

/**
 * Clocks used when building changes for a scan: derived if there is no clock row, and for a
 * stale record (see `hasStaleClocks`) every value path is treated as changed at `updatedAt`
 * (the before-image is unknown, so the changed paths cannot be told apart).
 */
export function effectiveClocks(
  t: SyncedTable,
  record: object,
  stored: FieldClocks | undefined,
  stampedUpdatedAt: string | undefined,
  deviceId: Id,
  offsetMs: number,
): FieldClocks {
  if (!stored) return deriveClocks(t, record, deviceId, offsetMs);
  if (!hasStaleClocks(record, stampedUpdatedAt)) return stored;
  const iso = (record as { updatedAt: string }).updatedAt;
  const h = hlcFromIso(new Date(Date.parse(iso) + offsetMs).toISOString(), deviceId);
  const out: FieldClocks = { ...stored };
  for (const p of Object.keys(toPaths(t, record as Record<string, unknown>))) out[p] = h;
  return out;
}

/** The record that brings a deck back for its remaining notes (`reviveDecksInUse`). */
export function revivedDeck(
  id: Id,
  gone: Deck | undefined,
  liveDecks: readonly Deck[],
  goneName: string,
  at: IsoDateTime,
): Deck {
  if (gone) return { ...gone, deletedAt: null, updatedAt: at };
  const last = liveDecks
    .map((d) => d.position)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .at(-1);
  return {
    id,
    parentId: null,
    name: goneName,
    archived: false,
    position: positionBetween(last ?? null, null),
    presetId: null,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
  };
}

/** True if the local record was restored (or created again) after the purged deletion `h`. */
export function keepsPurged(record: object, clocks: FieldClocks, h: Hlc | undefined): boolean {
  const deletedAt = (record as Record<string, unknown>).deletedAt;
  const mine = clocks.deletedAt;
  return h !== undefined && deletedAt === null && mine !== undefined && mine > h;
}

/**
 * True for the defaults of a device whose settings were never saved. They must not get a fresh
 * clock, or signing in on a new device would reset the settings of the account.
 */
export function isUnsavedSettings(t: SyncedTable, record: object): boolean {
  const iso = (record as Record<string, unknown>).updatedAt;
  return t === 'settings' && typeof iso === 'string' && Date.parse(iso) === 0;
}

/** Paths of a record that carry a value (what `repairStaleClocks` stamps and queues). */
export function valuePaths(t: SyncedTable, record: object): Path[] {
  return Object.keys(toPaths(t, record as Record<string, unknown>));
}
