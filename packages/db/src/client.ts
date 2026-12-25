import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { dbErrorCode } from './errors.js';
import * as schema from './schema/index.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const MAX_CONNECTIONS = 10;
/** A request must not wait forever for a free connection or an unreachable host. */
const CONNECT_TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runtime pool (role kartei_app, max 10 connections) and Drizzle instance. `onConnectionLost`
 * gets the error code (never the message) of every connection that breaks.
 */
export function createDb(
  appUrl: string,
  max: number = MAX_CONNECTIONS,
  onConnectionLost?: (code: string | undefined) => void,
): { pool: pg.Pool; db: Db } {
  const pool = new pg.Pool({
    connectionString: appUrl,
    max,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  // A failing connection (e.g. Postgres restart) must not crash the process. The pool only
  // listens while a client is idle; a client inside a transaction needs its own listener,
  // otherwise its `error` event is uncaught. The running query rejects on its own.
  pool.on('error', () => undefined);
  pool.on('connect', (client) => {
    client.on('error', (err) => onConnectionLost?.(dbErrorCode(err)));
  });
  return { pool, db: drizzle(pool, { schema }) };
}

/**
 * Runs `fn` in a transaction with `app.user_id` set (transaction-local), so RLS
 * policies see exactly this user. Without it `kartei_app` sees no rows.
 */
export async function withUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error('withUser: userId must be a UUID');
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}

/** For `/gesund`: true when the database answers `SELECT 1` within `timeoutMs`. */
export async function checkDatabase(pool: pg.Pool, timeoutMs = 2000): Promise<{ ok: boolean }> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<{ ok: boolean }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false }), timeoutMs);
  });
  const query = pool.query('SELECT 1').then(
    () => ({ ok: true }),
    () => ({ ok: false }),
  );
  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
