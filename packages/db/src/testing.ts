import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations, type RunMigrationsOptions } from './migrate.js';

const DEFAULT_URL = 'postgres://postgres:postgres@127.0.0.1:54329/postgres';
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
/** Fixed because the role kartei_app is cluster-wide and shared by all test databases. */
export const TEST_APP_PASSWORD = 'kartei-app-test-password';

export interface TestDatabase {
  name: string;
  /** Superuser connection to the test database (migration role). */
  migrationUrl: string;
  /** kartei_app connection to the test database. */
  appUrl: string;
  /** Applies migrations (default folder unless overridden). */
  migrate(overrides?: Partial<RunMigrationsOptions>): Promise<void>;
  drop(): Promise<void>;
}

/**
 * Creates a fresh database `kartei_test_<random>` on the server from TEST_DATABASE_URL (superuser).
 * Refuses non-local hosts so tests can never touch a real database. Not migrated yet.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const adminUrl = new URL(process.env['TEST_DATABASE_URL'] ?? DEFAULT_URL);
  // Query parameters such as host= or hostaddr= can redirect the connection elsewhere.
  if (adminUrl.search !== '') {
    throw new Error('TEST_DATABASE_URL must not contain query parameters');
  }
  if (!LOCAL_HOSTS.has(adminUrl.hostname)) {
    throw new Error('TEST_DATABASE_URL must point to 127.0.0.1, localhost or ::1');
  }
  const name = `kartei_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `Postgres for integration tests is not reachable (TEST_DATABASE_URL or default ${new URL(DEFAULT_URL).host}): ${(err as Error).message}`,
    );
  }
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const migrationUrl = new URL(adminUrl);
  migrationUrl.pathname = `/${name}`;
  const appUrl = new URL(migrationUrl);
  appUrl.username = 'kartei_app';
  appUrl.password = encodeURIComponent(TEST_APP_PASSWORD);

  return {
    name,
    migrationUrl: migrationUrl.toString(),
    appUrl: appUrl.toString(),
    migrate: (overrides) =>
      runMigrations({
        migrationUrl: migrationUrl.toString(),
        appUrl: appUrl.toString(),
        connectTimeoutMs: 5000,
        lockTimeoutMs: 30_000,
        ...overrides,
      }),
    async drop() {
      const client = new pg.Client({ connectionString: adminUrl.toString() });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}
