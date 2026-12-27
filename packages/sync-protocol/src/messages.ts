import { z } from 'zod';
import { FieldValueSchema, isDeleted } from './merge.js';
import { SyncedTableSchema } from './fields.js';
import { HlcSchema } from './hlc.js';

export const SYNC_PROTOCOL_VERSION = 1;
export const SYNC_PROTOCOL_HEADER = 'X-Sync-Protocol';
/**
 * Request header with the user id the client believes it is signed in as (ADR 0017 section 6,
 * ADR 0018 section 2). The server answers 409 `accountMismatch` if the session belongs to
 * someone else, 400 `accountHeaderRequired` if it is missing.
 */
export const SYNC_ACCOUNT_HEADER = 'X-Sync-Account';
export const PUSH_MAX_ITEMS = 500;
export const PULL_MAX_ITEMS = 1000;
export const MAX_RECORD_BYTES = 1_000_000;
export const MAX_PUSH_BODY_BYTES = 8 * 1024 * 1024;

export const ChangeRecordSchema = z.object({
  t: SyncedTableSchema,
  id: z.uuid(),
  f: z.record(z.string().min(1), FieldValueSchema),
});
export type ChangeRecord = z.infer<typeof ChangeRecordSchema>;

/** Review log on the wire; the server only checks `id` and `cardId`. */
export const ReviewLogWireSchema = z.looseObject({ id: z.uuid(), cardId: z.uuid() });
export type ReviewLogWire = z.infer<typeof ReviewLogWireSchema>;

export const HelloRequestSchema = z.object({
  deviceId: z.uuid(),
  cursor: z.number().int().nonnegative(),
  lastPushSeq: z.number().int().nonnegative(),
  instanceId: z.uuid().nullable(),
});
export type HelloRequest = z.infer<typeof HelloRequestSchema>;

export const HelloResponseSchema = z.object({
  instanceId: z.uuid(),
  serverTime: z.number().int(),
  status: z.enum(['ok', 'dataLoss', 'newDevice']),
  accountEmpty: z.boolean(),
  maxSeq: z.number().int().nonnegative(),
});
export type HelloResponse = z.infer<typeof HelloResponseSchema>;

export const PushRequestSchema = z
  .object({
    deviceId: z.uuid(),
    instanceId: z.uuid(),
    changes: z.array(ChangeRecordSchema),
    logs: z.array(ReviewLogWireSchema),
  })
  .refine((r) => r.changes.length + r.logs.length <= PUSH_MAX_ITEMS, {
    message: `at most ${PUSH_MAX_ITEMS} entries per push`,
  });
export type PushRequest = z.infer<typeof PushRequestSchema>;

export const PushResponseSchema = z.object({
  serverTime: z.number().int(),
  maxSeq: z.number().int().nonnegative(),
  rejected: z.array(
    z.object({
      t: z.string(),
      id: z.string(),
      reason: z.enum(['clockAhead', 'tooLarge', 'invalid']),
    }),
  ),
});
export type PushResponse = z.infer<typeof PushResponseSchema>;

export const PullResponseSchema = z
  .object({
    instanceId: z.uuid(),
    serverTime: z.number().int(),
    cursor: z.number().int().nonnegative(),
    hasMore: z.boolean(),
    changes: z.array(ChangeRecordSchema),
    logs: z.array(ReviewLogWireSchema),
    /** `h` is the clock of the deletion, so a device can tell a later restore from an old copy. */
    purged: z.array(z.object({ t: SyncedTableSchema, id: z.uuid(), h: HlcSchema.optional() })),
  })
  .refine((r) => r.changes.length + r.logs.length <= PULL_MAX_ITEMS, {
    message: `at most ${PULL_MAX_ITEMS} entries per pull`,
  });
export type PullResponse = z.infer<typeof PullResponseSchema>;

/** Body of a 426 response. */
export const ProtocolErrorSchema = z.object({
  minVersion: z.number().int(),
  maxVersion: z.number().int(),
});

/**
 * Checks the `X-Sync-Protocol` header value: accepted are the current
 * version and the one before (ADR 0017 section 6/11).
 */
export function checkProtocolVersion(
  header: string | null | undefined,
): { ok: true } | { ok: false; minVersion: number; maxVersion: number } {
  const maxVersion = SYNC_PROTOCOL_VERSION;
  const minVersion = Math.max(1, SYNC_PROTOCOL_VERSION - 1);
  const v =
    header !== null && header !== undefined && /^\d+$/.test(header.trim()) ? Number(header) : NaN;
  if (Number.isInteger(v) && v >= minVersion && v <= maxVersion) return { ok: true };
  return { ok: false, minVersion, maxVersion };
}

/** True if a serialized record exceeds {@link MAX_RECORD_BYTES}. */
export function isRecordTooLarge(rec: ChangeRecord): boolean {
  return recordBytes(rec) > MAX_RECORD_BYTES;
}

/** Room for the few fields a deletion adds to a record. */
const DELETION_BYTES = 1024;

/**
 * True if storing `next` instead of `cur` would exceed the size limit. Records that are already
 * bigger may still shrink or be deleted, otherwise a deletion would never reach the server.
 */
export function outgrowsLimit(cur: ChangeRecord | undefined, next: ChangeRecord): boolean {
  const size = recordBytes(next);
  if (size <= MAX_RECORD_BYTES) return false;
  if (!cur) return true;
  const deletes = !isDeleted(cur.f) && isDeleted(next.f);
  return size > recordBytes(cur) + (deletes ? DELETION_BYTES : 0);
}

const DELETION_FIELDS: readonly string[] = ['deletedAt', 'updatedAt', 'updatedBeforeDelete'];

/**
 * What remains of a refused change that also deletes the record: only the deletion, so it does not
 * get lost together with content that is too big. Undefined if the change deletes nothing.
 */
export function deletionOnly(ch: ChangeRecord): ChangeRecord | undefined {
  if (!isDeleted(ch.f)) return undefined;
  const f = Object.fromEntries(Object.entries(ch.f).filter(([p]) => DELETION_FIELDS.includes(p)));
  return { t: ch.t, id: ch.id, f };
}

const recordBytes = (rec: ChangeRecord): number => utf8Length(JSON.stringify(rec));

function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}
