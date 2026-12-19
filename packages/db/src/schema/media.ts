import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { ownedByUser } from '../rls.js';
import { authUser } from './auth.js';

// Media tables (ADR 0018, section 3). Only metadata; the bytes live in MEDIA_DIR/<user_id>/<hash>.
// Foreign keys cascade, so deleting an account removes the rows (files: ADR 0012 section 6).

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => authUser.id, { onDelete: 'cascade' });
const hash = () => char('hash', { length: 64 }).notNull();
const bigintNumber = (name: string) => bigint(name, { mode: 'number' });

export const mediaBlobs = pgTable(
  'media_blobs',
  {
    userId: userId(),
    hash: hash(),
    size: bigintNumber('size').notNull(),
    mime: text('mime').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    /** Set by the cleanup job; NULL = in use. */
    unreferencedSince: tstz('unreferenced_since'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.hash] }),
    check('media_blobs_hash_hex', sql`${t.hash} ~ '^[0-9a-f]{64}$'`),
    check('media_blobs_size_positive', sql`${t.size} > 0`),
    ownedByUser('media_blobs'),
  ],
).enableRLS();

export const mediaUploads = pgTable(
  'media_uploads',
  {
    userId: userId(),
    hash: hash(),
    length: bigintNumber('length').notNull(),
    mime: text('mime').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    /** Lease of a running PATCH (works across app instances). */
    busyUntil: tstz('busy_until'),
    /** Owner token of the lease; only its holder may extend or release it. */
    leaseId: uuid('lease_id'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.hash] }),
    check('media_uploads_hash_hex', sql`${t.hash} ~ '^[0-9a-f]{64}$'`),
    check('media_uploads_length_positive', sql`${t.length} > 0`),
    ownedByUser('media_uploads'),
  ],
).enableRLS();

/** Last run of daily jobs (name -> time). No user data, listed in RLS_EXEMPT. */
export const maintenanceRuns = pgTable('maintenance_runs', {
  name: text('name').primaryKey(),
  lastRunAt: tstz('last_run_at').notNull(),
});
