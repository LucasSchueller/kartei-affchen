import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** Absolute path of the migrations folder (same relative position from src/ and dist/). */
export const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

export const APP_ROLE = 'kartei_app';
const LOCK_KEY = 727100001;
const SCRAM_ITERATIONS = 4096;
const SCRAM_FORMAT = /^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/;
const ROLE_RETRY_CODES = new Set(['42710', '23505', 'XX000']);

export interface MigrationLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface RunMigrationsOptions {
  /** Connection of the owner role (`DATABASE_MIGRATION_URL`). */
  migrationUrl: string;
  /** Runtime connection (`DATABASE_URL`); user must be kartei_app. */
  appUrl: string;
  logger?: MigrationLogger;
  /** Defaults to the folder shipped with this package. */
  migrationsFolder?: string;
  /** Retry window for the first connection, default 60 s. */
  connectTimeoutMs?: number;
  /** Retry window for the advisory lock, default 120 s. */
  lockTimeoutMs?: number;
}

const silent: MigrationLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class MigrationError extends Error {
  constructor(step: string, cause: unknown) {
    const code = (cause as { code?: unknown } | null)?.code;
    // Deliberately no cause and no original message: they may contain URLs.
    super(`Migration failed in step "${step}"${typeof code === 'string' ? ` (${code})` : ''}`);
    this.name = 'MigrationError';
  }
}

/** SCRAM-SHA-256 verifier (RFC 7677) so the plaintext password never reaches Postgres. */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16)): string {
  const salted = pbkdf2Sync(password, salt, SCRAM_ITERATIONS, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

function parseAppUrl(appUrl: string): string {
  let url: URL;
  try {
    url = new URL(appUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }
  if (decodeURIComponent(url.username) !== APP_ROLE) {
    throw new Error(`DATABASE_URL must use the user ${APP_ROLE}`);
  }
  const password = decodeURIComponent(url.password);
  if (password === '') throw new Error('DATABASE_URL must contain a password');
  // SASLprep (RFC 4013) is not implemented; non-ASCII would yield a wrong verifier.
  if (!/^[\x21-\x7e]+$/.test(password)) {
    throw new Error('DATABASE_URL password must consist of printable ASCII characters only');
  }
  return password;
}

async function connect(
  url: string,
  timeoutMs: number,
  logger: MigrationLogger,
): Promise<pg.Client> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const client = new pg.Client({ connectionString: url });
    client.on('error', () => logger.warn('database connection error'));
    try {
      await client.connect();
      return client;
    } catch (err) {
      await client.end().catch(() => logger.warn('closing the failed connection failed'));
      if (Date.now() >= deadline) throw err;
      logger.warn('database not reachable yet, retrying');
      await sleep(1000);
    }
  }
}

async function acquireLock(
  client: pg.Client,
  timeoutMs: number,
  logger: MigrationLogger,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [LOCK_KEY],
    );
    if (res.rows[0]?.locked) return;
    if (Date.now() >= deadline)
      throw Object.assign(new Error('lock timeout'), { code: 'LOCK_TIMEOUT' });
    logger.info('waiting for migration lock');
    await sleep(1000);
  }
}

async function ensureRole(
  client: pg.Client,
  password: string,
  logger: MigrationLogger,
): Promise<void> {
  const verifier = scramVerifier(password);
  if (!SCRAM_FORMAT.test(verifier)) throw new Error('invalid SCRAM verifier');
  // Validated against SCRAM_FORMAT: no quote characters possible.
  const attrs = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${verifier}'`;
  for (let attempt = 1; ; attempt++) {
    try {
      await client.query('BEGIN');
      const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
      await client.query(
        exists.rowCount
          ? `ALTER ROLE ${APP_ROLE} WITH ${attrs}`
          : `CREATE ROLE ${APP_ROLE} ${attrs}`,
      );
      await client.query('COMMIT');
      return;
    } catch (err) {
      // the original cause is rethrown below; a failed rollback is only logged
      await client.query('ROLLBACK').catch(() => logger.warn('rollback failed'));
      const code = (err as { code?: string }).code;
      if (attempt >= 3 || code === undefined || !ROLE_RETRY_CODES.has(code)) throw err;
      await sleep(100 * attempt);
    }
  }
}

async function verifyAppRole(appUrl: string, logger: MigrationLogger): Promise<void> {
  const client = new pg.Client({ connectionString: appUrl });
  client.on('error', () => logger.warn('role check connection error'));
  await client.connect();
  try {
    const res = await client.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      'SELECT current_user, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user',
    );
    const row = res.rows[0];
    if (row?.current_user !== APP_ROLE || row.rolsuper || row.rolbypassrls) {
      throw Object.assign(new Error('unsafe runtime role'), { code: 'ROLE_CHECK' });
    }
  } finally {
    await client.end().catch(() => logger.warn('closing the role check connection failed'));
  }
}

/**
 * Startup migration (ADR 0002): connect, take the advisory lock, ensure the role kartei_app,
 * apply open migrations in one transaction, verify the runtime role, release the lock.
 * Throws `MigrationError` (step and Postgres code only, never URLs or passwords).
 */
export async function runMigrations(options: RunMigrationsOptions): Promise<void> {
  const logger = options.logger ?? silent;
  let step = 'config';
  let client: pg.Client | undefined;
  let locked = false;
  try {
    const password = parseAppUrl(options.appUrl);
    step = 'connect';
    client = await connect(options.migrationUrl, options.connectTimeoutMs ?? 60_000, logger);
    step = 'lock';
    await acquireLock(client, options.lockTimeoutMs ?? 120_000, logger);
    locked = true;
    step = 'role';
    await ensureRole(client, password, logger);
    step = 'migrate';
    await migrate(drizzle(client), {
      migrationsFolder: options.migrationsFolder ?? migrationsFolder,
    });
    step = 'verify';
    await verifyAppRole(options.appUrl, logger);
    logger.info('migrations done');
  } catch (err) {
    const error = new MigrationError(step, err);
    logger.error(error.message);
    throw error;
  } finally {
    if (client) {
      if (locked) {
        await client
          .query('SELECT pg_advisory_unlock($1)', [LOCK_KEY])
          .catch(() => logger.warn('releasing the migration lock failed'));
      }
      await client.end().catch(() => logger.warn('closing the connection failed'));
    }
  }
}
