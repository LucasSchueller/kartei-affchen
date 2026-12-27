import { withUser, type Db, type Tx } from '@kartei/db';
import {
  LOCAL_ONLY_FIELDS,
  MAX_DRIFT_MS,
  PULL_MAX_ITEMS,
  PUSH_MAX_ITEMS,
  detectDataLoss,
  fieldMapValues,
  fromPaths,
  deletionOnly,
  isDeleted,
  isRecordTooLarge,
  outgrowsLimit,
  mergeFields,
  parseHlc,
  revivesPurged,
  unescapeSegment,
  type ChangeRecord,
  type FieldMap,
  type HelloRequest,
  type HelloResponse,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type ReviewLogWire,
  type SyncedTable,
} from '@kartei/sync-protocol';
import { sql } from 'drizzle-orm';

/** Error carrying the HTTP status of the answer (ADR 0017 section 6). */
export class SyncError extends Error {
  constructor(
    readonly status: 409 | 413,
    readonly code: 'instanceMismatch' | 'tooManyItems',
  ) {
    super(`${status} ${code}`);
  }
}

export interface SyncService {
  hello(userId: string, req: HelloRequest): Promise<HelloResponse>;
  push(userId: string, req: PushRequest): Promise<PushResponse>;
  pull(userId: string, cursor: number, limit: number, deviceId: string): Promise<PullResponse>;
  /** Tombstones records deleted more than `days` ago; returns how many (ADR 0017 section 7). */
  purgeDeleted(days: number): Promise<number>;
}

interface RecordRow extends Record<string, unknown> {
  tbl: string;
  id: string;
  data: unknown;
  field_hlc: FieldMap;
  server_seq: string | number;
  deleted_since: Date | null;
  purged: boolean;
}

/** Locks writers per user so that `server_seq` becomes visible in order (ADR 0017 section 7). */
// Key must equal the one in sync_purge_deleted() (migration 0002): 'sync:' + lowercase uuid.
const lockUser = (tx: Tx, userId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('sync:' || lower(${userId}::text)))`);

async function instanceId(tx: Tx): Promise<string> {
  const r = await tx.execute<{ instance_id: string }>(sql`SELECT instance_id FROM sync_server`);
  const id = r.rows[0]?.instance_id;
  if (!id) throw new Error('sync_server row missing');
  return id;
}

async function maxSeq(tx: Tx, userId: string): Promise<number> {
  const r = await tx.execute<{ m: string | null }>(sql`
    SELECT greatest(
      (SELECT max(server_seq) FROM sync_record WHERE user_id = ${userId}),
      (SELECT max(server_seq) FROM sync_review_log WHERE user_id = ${userId})
    ) AS m`);
  return Number(r.rows[0]?.m ?? 0);
}

async function touchDevice(tx: Tx, userId: string, deviceId: string, seq: number): Promise<void> {
  await tx.execute(sql`
    INSERT INTO sync_device (user_id, device_id, high_water)
    VALUES (${userId}, ${deviceId}, ${seq})
    ON CONFLICT (user_id, device_id) DO UPDATE
      SET high_water = greatest(sync_device.high_water, excluded.high_water), last_seen = now()`);
}

/** Drops local-only paths (e.g. `schedule/...`) a client should never have sent (ADR 0017). */
function stripLocalOnly(ch: ChangeRecord): ChangeRecord {
  const local = (LOCAL_ONLY_FIELDS as Record<string, readonly string[]>)[ch.t] ?? [];
  if (local.length === 0) return ch;
  const f: FieldMap = {};
  for (const [path, fv] of Object.entries(ch.f)) {
    const top = unescapeSegment(path.split('/')[0] ?? '');
    if (!local.includes(top)) f[path] = fv;
  }
  return { ...ch, f };
}

export function createSyncService(db: Db, now: () => number = Date.now): SyncService {
  return {
    hello: (userId, req) =>
      withUser(db, userId, async (tx) => {
        const instance = await instanceId(tx);
        const hw = await tx.execute<{ high_water: string }>(
          sql`SELECT high_water FROM sync_device WHERE user_id = ${userId} AND device_id = ${req.deviceId}`,
        );
        const row = hw.rows[0];
        const empty = await tx.execute<{ e: boolean }>(sql`
          SELECT NOT EXISTS (SELECT 1 FROM sync_record WHERE user_id = ${userId})
             AND NOT EXISTS (SELECT 1 FROM sync_review_log WHERE user_id = ${userId}) AS e`);
        return {
          instanceId: instance,
          serverTime: now(),
          status: detectDataLoss(req, {
            instanceId: instance,
            deviceHighWater: row ? Number(row.high_water) : null,
          }),
          accountEmpty: empty.rows[0]?.e ?? true,
          maxSeq: await maxSeq(tx, userId),
        };
      }),

    push: (userId, req) => {
      if (req.changes.length + req.logs.length > PUSH_MAX_ITEMS)
        throw new SyncError(413, 'tooManyItems');
      return withUser(db, userId, async (tx) => {
        if (req.instanceId.toLowerCase() !== (await instanceId(tx)))
          throw new SyncError(409, 'instanceMismatch');
        await lockUser(tx, userId);
        const rejected: PushResponse['rejected'] = [];
        const nowMs = now();
        for (const raw of req.changes) {
          const ch = stripLocalOnly(raw);
          if (Object.keys(ch.f).length === 0) continue;
          if (Object.values(ch.f).some((fv) => parseHlc(fv.h).ms - nowMs > MAX_DRIFT_MS)) {
            rejected.push({ t: ch.t, id: ch.id, reason: 'clockAhead' });
            continue;
          }
          const fits = !isRecordTooLarge(ch) && (await mergeChange(tx, userId, ch)) !== 'tooLarge';
          if (fits) continue;
          const deletion = deletionOnly(ch);
          if (!deletion || (await mergeChange(tx, userId, deletion, true)) === 'tooLarge')
            rejected.push({ t: ch.t, id: ch.id, reason: 'tooLarge' });
        }
        for (const log of req.logs) await insertLog(tx, userId, log);
        const seq = await maxSeq(tx, userId);
        await touchDevice(tx, userId, req.deviceId, seq);
        return { serverTime: nowMs, maxSeq: seq, rejected };
      });
    },

    pull: (userId, cursor, limit, deviceId) =>
      withUser(db, userId, async (tx) => {
        const lim = Math.max(1, Math.min(limit, PULL_MAX_ITEMS));
        const r = await tx.execute<RecordRow & { kind: 'r' | 'l'; card_id: string | null }>(sql`
          SELECT * FROM (
            (SELECT 'r' AS kind, tbl, id, data, field_hlc, server_seq, purged
               FROM sync_record WHERE user_id = ${userId} AND server_seq > ${cursor})
            UNION ALL
            (SELECT 'l' AS kind, NULL AS tbl, id, data, NULL AS field_hlc, server_seq, false AS purged
               FROM sync_review_log WHERE user_id = ${userId} AND server_seq > ${cursor})
          ) u ORDER BY server_seq LIMIT ${lim + 1}`);
        const page = r.rows.slice(0, lim);
        const changes: ChangeRecord[] = [];
        const logs: ReviewLogWire[] = [];
        const purged: PullResponse['purged'] = [];
        for (const row of page) {
          if (row.kind === 'l') logs.push(row.data as ReviewLogWire);
          else if (row.purged) {
            const h = row.field_hlc['deletedAt']?.h;
            purged.push({ t: row.tbl as SyncedTable, id: row.id, ...(h ? { h } : {}) });
          } else changes.push({ t: row.tbl as SyncedTable, id: row.id, f: row.field_hlc });
        }
        const last = page[page.length - 1];
        // An empty page must not raise the high-water mark to a client-supplied cursor: that
        // would hide a restored backup (section 9). Clamp to what exists.
        const next = last ? Number(last.server_seq) : Math.min(cursor, await maxSeq(tx, userId));
        await touchDevice(tx, userId, deviceId, next);
        return {
          instanceId: await instanceId(tx),
          serverTime: now(),
          cursor: next,
          hasMore: r.rows.length > lim,
          changes,
          logs,
          purged,
        };
      }),

    async purgeDeleted(days) {
      const r = await db.execute<{ n: string }>(sql`SELECT sync_purge_deleted(${days}) AS n`);
      return Number(r.rows[0]?.n ?? 0);
    },
  };

  async function mergeChange(
    tx: Tx,
    userId: string,
    ch: ChangeRecord,
    onlyKnown = false,
  ): Promise<'tooLarge' | undefined> {
    const cur = (
      await tx.execute<RecordRow>(sql`
        SELECT tbl, id, data, field_hlc, server_seq, deleted_since, purged FROM sync_record
        WHERE user_id = ${userId} AND tbl = ${ch.t} AND id = ${ch.id} FOR UPDATE`)
    ).rows[0];
    // Never seen here: nothing to delete, and a record of deletion fields alone would be broken.
    if (!cur && onlyKnown) return undefined;
    if (cur?.purged && !revivesPurged(cur.field_hlc, ch.f)) return undefined;
    const { merged, changed } = mergeFields(cur?.field_hlc, ch.f);
    if (cur && changed.length === 0) return undefined;
    // The limit holds for the record as it is stored.
    const before = cur && { t: ch.t, id: ch.id, f: cur.field_hlc };
    if (outgrowsLimit(before, { t: ch.t, id: ch.id, f: merged })) return 'tooLarge';
    const data = { ...fromPaths(ch.t, fieldMapValues(merged)) };
    const deleted = isDeleted(merged);
    const since = deleted ? (cur?.deleted_since ?? new Date(now())) : null;
    await tx.execute(sql`
      INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq, deleted_since)
      VALUES (${userId}, ${ch.t}, ${ch.id}, ${JSON.stringify(data)}::jsonb,
              ${JSON.stringify(merged)}::jsonb, nextval('sync_seq'), ${since})
      ON CONFLICT (user_id, tbl, id) DO UPDATE
        SET data = excluded.data, field_hlc = excluded.field_hlc,
            server_seq = excluded.server_seq, deleted_since = excluded.deleted_since,
            purged = false`);
    return undefined;
  }

  async function insertLog(tx: Tx, userId: string, log: ReviewLogWire): Promise<void> {
    // First one wins, a repeat (even with other content) is not an error (section 5).
    await tx.execute(sql`
      INSERT INTO sync_review_log (user_id, id, card_id, data, server_seq)
      VALUES (${userId}, ${log.id}, ${log.cardId}, ${JSON.stringify(log)}::jsonb, nextval('sync_seq'))
      ON CONFLICT (user_id, id) DO NOTHING`);
  }
}
