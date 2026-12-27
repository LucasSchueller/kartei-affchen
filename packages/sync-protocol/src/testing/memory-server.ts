import { detectDataLoss } from '../data-loss.js';
import { MAX_DRIFT_MS, parseHlc } from '../hlc.js';
import { fromPaths, type SyncedTable } from '../fields.js';
import { fieldMapValues, isDeleted, mergeFields, revivesPurged, type FieldMap } from '../merge.js';
import {
  PULL_MAX_ITEMS,
  PUSH_MAX_ITEMS,
  deletionOnly,
  isRecordTooLarge,
  outgrowsLimit,
  type ChangeRecord,
  type HelloRequest,
  type HelloResponse,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type ReviewLogWire,
} from '../messages.js';

/** Error carrying the HTTP status the real server would answer with. */
export class SyncServerError extends Error {
  constructor(
    readonly status: 400 | 409 | 413,
    readonly code: string,
  ) {
    super(`${status} ${code}`);
  }
}

interface StoredRecord {
  t: SyncedTable;
  id: string;
  fields: FieldMap;
  seq: number;
  deletedSinceMs: number | null;
  purged: boolean;
}
interface StoredLog {
  data: ReviewLogWire;
  seq: number;
}

/** Opaque, JSON-serializable server state for backup simulation. */
export interface MemoryServerSnapshot {
  instanceId: string;
  seq: number;
  records: StoredRecord[];
  logs: StoredLog[];
  devices: [string, number][];
}

/**
 * In-process single-account sync server using the same merge and
 * detection logic as the real server (ADR 0017 section 13).
 */
export class MemorySyncServer {
  private instanceId: string;
  private seq = 0;
  private records = new Map<string, StoredRecord>();
  private logs = new Map<string, StoredLog>();
  private devices = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    instanceId: string = randomUuid(),
  ) {
    this.instanceId = instanceId;
  }

  /** Handles `hello`. */
  hello(req: HelloRequest): HelloResponse {
    const hw = this.devices.get(req.deviceId) ?? null;
    return {
      instanceId: this.instanceId,
      serverTime: this.now(),
      status: detectDataLoss(req, { instanceId: this.instanceId, deviceHighWater: hw }),
      accountEmpty: this.records.size === 0 && this.logs.size === 0,
      maxSeq: this.seq,
    };
  }

  /** Merges one change; false if the record would get too big. */
  private merge(ch: ChangeRecord, nowMs: number): boolean {
    const key = `${ch.t}:${ch.id}`;
    const cur = this.records.get(key);
    if (cur?.purged && !revivesPurged(cur.fields, ch.f)) return true;
    const { merged, changed } = mergeFields(cur?.fields, ch.f);
    if (cur && changed.length === 0) return true;
    const before = cur && { t: ch.t, id: ch.id, f: cur.fields };
    if (outgrowsLimit(before, { t: ch.t, id: ch.id, f: merged })) return false;
    const rec: StoredRecord = cur ?? {
      t: ch.t,
      id: ch.id,
      fields: {},
      seq: 0,
      deletedSinceMs: null,
      purged: false,
    };
    rec.fields = merged;
    rec.purged = false;
    rec.seq = ++this.seq;
    rec.deletedSinceMs = isDeleted(merged) ? (rec.deletedSinceMs ?? nowMs) : null;
    this.records.set(key, rec);
    return true;
  }

  /** Handles `push`; throws {@link SyncServerError} for 409 and 413. */
  push(req: PushRequest): PushResponse {
    if (req.instanceId.toLowerCase() !== this.instanceId)
      throw new SyncServerError(409, 'instanceMismatch');
    if (req.changes.length + req.logs.length > PUSH_MAX_ITEMS)
      throw new SyncServerError(413, 'tooManyItems');
    const rejected: PushResponse['rejected'] = [];
    const nowMs = this.now();
    for (const ch of req.changes) {
      if (Object.values(ch.f).some((fv) => parseHlc(fv.h).ms - nowMs > MAX_DRIFT_MS)) {
        rejected.push({ t: ch.t, id: ch.id, reason: 'clockAhead' });
        continue;
      }
      const fits = !isRecordTooLarge(ch) && this.merge(ch, nowMs);
      if (fits) continue;
      const deletion = deletionOnly(ch);
      const known = this.records.has(`${ch.t}:${ch.id}`);
      if (!deletion || (known && !this.merge(deletion, nowMs)))
        rejected.push({ t: ch.t, id: ch.id, reason: 'tooLarge' });
    }
    for (const log of req.logs) {
      if (this.logs.has(log.id)) continue;
      this.logs.set(log.id, { data: log, seq: ++this.seq });
    }
    this.touch(req.deviceId, this.seq);
    return { serverTime: nowMs, maxSeq: this.seq, rejected };
  }

  /** Handles `pull` (limit is clamped to {@link PULL_MAX_ITEMS}). */
  pull(cursor: number, limit: number, deviceId: string): PullResponse {
    const lim = Math.max(1, Math.min(limit, PULL_MAX_ITEMS));
    type Row = { seq: number; rec?: StoredRecord; log?: StoredLog };
    const rows: Row[] = [
      ...[...this.records.values()]
        .filter((r) => r.seq > cursor)
        .map((rec) => ({ seq: rec.seq, rec })),
      ...[...this.logs.values()]
        .filter((l) => l.seq > cursor)
        .map((log) => ({ seq: log.seq, log })),
    ].sort((a, b) => a.seq - b.seq);
    const page = rows.slice(0, lim);
    const changes: ChangeRecord[] = [];
    const logs: ReviewLogWire[] = [];
    const purged: PullResponse['purged'] = [];
    for (const r of page) {
      if (r.log) logs.push(r.log.data);
      else if (r.rec!.purged) {
        const h = r.rec!.fields['deletedAt']?.h;
        purged.push({ t: r.rec!.t, id: r.rec!.id, ...(h ? { h } : {}) });
      } else changes.push({ t: r.rec!.t, id: r.rec!.id, f: r.rec!.fields });
    }
    const next = page.length > 0 ? page[page.length - 1]!.seq : cursor;
    this.touch(deviceId, next);
    return {
      instanceId: this.instanceId,
      serverTime: this.now(),
      cursor: next,
      hasMore: rows.length > lim,
      changes,
      logs,
      purged,
    };
  }

  /** Current plain record as stored (without clocks), for assertions. */
  getRecord(t: SyncedTable, id: string): Record<string, unknown> | undefined {
    const rec = this.records.get(`${t}:${id}`);
    return rec ? fromPaths(t, fieldMapValues(rec.fields)) : undefined;
  }

  /** All stored review logs, for assertions. */
  getLogs(): ReviewLogWire[] {
    return [...this.logs.values()].map((l) => l.data);
  }

  /**
   * Tombstones records deleted more than `days` ago (ADR 0017 section 7):
   * keeps only `deletedAt`, marks purged and assigns a new sequence number.
   */
  purgeDeleted(days: number): number {
    let n = 0;
    for (const rec of this.records.values()) {
      if (rec.purged || rec.deletedSinceMs === null) continue;
      if (this.now() - rec.deletedSinceMs < days * 86_400_000) continue;
      const del = rec.fields['deletedAt'];
      rec.fields = del ? { deletedAt: del } : {};
      rec.purged = true;
      rec.seq = ++this.seq;
      n++;
    }
    return n;
  }

  /** Deep copy of the whole state (simulates a database backup). */
  snapshot(): MemoryServerSnapshot {
    return deepCopy({
      instanceId: this.instanceId,
      seq: this.seq,
      records: [...this.records.values()],
      logs: [...this.logs.values()],
      devices: [...this.devices.entries()],
    });
  }

  /** Replaces the whole state by a snapshot (simulates restoring a backup). */
  restore(snap: MemoryServerSnapshot): void {
    const s = deepCopy(snap);
    this.instanceId = s.instanceId;
    this.seq = s.seq;
    this.records = new Map(s.records.map((r) => [`${r.t}:${r.id}`, r]));
    this.logs = new Map(s.logs.map((l) => [String(l.data.id), l]));
    this.devices = new Map(s.devices);
  }

  private touch(deviceId: string, seq: number): void {
    this.devices.set(deviceId, Math.max(this.devices.get(deviceId) ?? 0, seq));
  }
}

function deepCopy<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function randomUuid(): string {
  const hex = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]!}${hex(3)}-${hex(12)}`;
}
