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

/** Tables in `public` without user reference: table name -> reason. Empty in M0. */
export const RLS_EXEMPT: Readonly<Record<string, string>> = {};
