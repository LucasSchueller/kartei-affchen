import { sql } from 'drizzle-orm';
import { pgPolicy, pgRole } from 'drizzle-orm/pg-core';

/** The runtime role. Created by `runMigrations`, so it is declared as existing. */
export const appRole = pgRole('kartei_app').existing();

/**
 * RLS policy for every table with a `user_id` column (ADR 0002):
 * `pgTable('t', {...}, () => [ownedByUser('t')])`.
 */
export function ownedByUser(tableName: string, column = 'user_id') {
  const col = sql.identifier(column);
  return pgPolicy(`${tableName}_owner`, {
    for: 'all',
    to: appRole,
    using: sql`${col} = app_current_user_id()`,
    withCheck: sql`${col} = app_current_user_id()`,
  });
}

const AUTH_REASON =
  'Account table (ADR 0012): read by Better Auth and the lockout logic before an identity exists; only packages/auth accesses it.';

const SYNC_SERVER_REASON =
  'Single row with the instance id (ADR 0017 section 7), no user data; kartei_app may only read it.';
const MAINTENANCE_REASON =
  'Run times of daily maintenance jobs (ADR 0018 section 5), no user data, written by the maintenance job only.';

/** Tables in `public` without user reference: table name -> reason. */
export const RLS_EXEMPT: Readonly<Record<string, string>> = {
  auth_user: AUTH_REASON,
  auth_session: AUTH_REASON,
  auth_account: AUTH_REASON,
  auth_verification: AUTH_REASON,
  auth_invitation: AUTH_REASON,
  auth_rate_limit: AUTH_REASON,
  auth_lockout: AUTH_REASON,
  auth_deleted_user: AUTH_REASON,
  auth_passkey: AUTH_REASON,
  auth_connector_grant: AUTH_REASON,
  auth_connector_code: AUTH_REASON,
  auth_connector_token: AUTH_REASON,
  sync_server: SYNC_SERVER_REASON,
  maintenance_runs: MAINTENANCE_REASON,
};

/**
 * Tables where `kartei_app` deliberately lacks some of the four rights
 * (append-only, ADR 0017 section 7): table name -> rights it must NOT have.
 * Rows disappear only via the account cascade and `sync_purge_deleted`.
 */
export const RLS_RIGHTS_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  sync_record: ['DELETE'],
  sync_review_log: ['DELETE'],
};
