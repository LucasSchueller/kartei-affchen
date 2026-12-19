import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  timestamp,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { ownedByUser } from '../rls.js';
import { authUser } from './auth.js';

// Sync tables (ADR 0017, section 7). The server stores records generically: `data` is the merged
// record, `field_hlc` the per-path clocks. One shared sequence numbers records and review logs, so
// a single cursor per device is enough. Migration 0002_sync additionally holds the purge function
// `sync_purge_deleted(days)` and the single `sync_server` row (custom SQL, not derivable).

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => authUser.id, { onDelete: 'cascade' });
// bigint as number: server_seq stays far below 2^53 (one number per change).
const bigintNumber = (name: string) => bigint(name, { mode: 'number' });

export const syncSeq = pgSequence('sync_seq');

export const syncRecord = pgTable(
  'sync_record',
  {
    userId: userId(),
    tbl: text('tbl').notNull(),
    id: uuid('id').notNull(),
    data: jsonb('data').notNull(),
    fieldHlc: jsonb('field_hlc').notNull(),
    serverSeq: bigintNumber('server_seq').notNull(),
    deletedSince: tstz('deleted_since'),
    purged: boolean('purged').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tbl, t.id] }),
    index('sync_record_seq').on(t.userId, t.serverSeq),
    index('sync_record_purge')
      .on(t.deletedSince)
      .where(sql`${t.deletedSince} IS NOT NULL AND NOT ${t.purged}`),
    ownedByUser('sync_record'),
  ],
).enableRLS();

export const syncReviewLog = pgTable(
  'sync_review_log',
  {
    userId: userId(),
    id: uuid('id').notNull(),
    cardId: uuid('card_id').notNull(),
    data: jsonb('data').notNull(),
    serverSeq: bigintNumber('server_seq').notNull(),
    receivedAt: tstz('received_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    index('sync_review_log_seq').on(t.userId, t.serverSeq),
    ownedByUser('sync_review_log'),
  ],
).enableRLS();

export const syncDevice = pgTable(
  'sync_device',
  {
    userId: userId(),
    deviceId: uuid('device_id').notNull(),
    /** max(delivered cursor, pushed seq): detects a restored server backup (section 9). */
    highWater: bigintNumber('high_water').notNull().default(0),
    lastSeen: tstz('last_seen').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deviceId] }), ownedByUser('sync_device')],
).enableRLS();

/** One row, no user data. Listed in RLS_EXEMPT; `kartei_app` may only read it. */
export const syncServer = pgTable(
  'sync_server',
  {
    singleton: boolean('singleton').primaryKey().default(true),
    instanceId: uuid('instance_id')
      .notNull()
      .default(sql`gen_random_uuid()`),
  },
  (t) => [check('sync_server_singleton', sql`${t.singleton}`)],
);
