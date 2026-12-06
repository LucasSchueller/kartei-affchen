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
};
