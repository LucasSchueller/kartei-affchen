import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '@kartei/db';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { startServer, type RunningServer } from './start.js';

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

describe('startServer against a real Postgres', () => {
  let testDb: TestDatabase;
  let dir: string;
  let running: RunningServer | undefined;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    dir = mkdtempSync(join(tmpdir(), 'kartei-start-'));
  });
  afterEach(async () => {
    await running?.close();
    running = undefined;
  });
  afterAll(async () => {
    await testDb.drop().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  });

  const config = (overrides: Record<string, string> = {}) =>
    loadConfig({
      DATABASE_URL: testDb.appUrl,
      DATABASE_MIGRATION_URL: testDb.migrationUrl,
      TRUSTED_PROXIES: '127.0.0.1',
      MEDIA_DIR: dir,
      PORT: '3000',
      ...overrides,
    });

  const health = async (r: RunningServer) => {
    const res = await fetch(`http://127.0.0.1:${String(r.port)}/gesund`);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  it('migrates before listening, reports the database as ok, and 503 once it is gone', async () => {
    running = await startServer(config(), { logger: silent, port: 0, databaseTimeoutMs: 3000 });

    const { pool } = createDb(testDb.migrationUrl, 1);
    try {
      const res = await pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
      );
      expect(res.rows[0]?.n).toBeGreaterThan(0);
    } finally {
      await pool.end();
    }

    const ok = await health(running);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'ok', database: 'ok' });

    await testDb.drop();
    const down = await health(running);
    expect(down.status).toBe(503);
    expect(down.body).toMatchObject({ status: 'error', database: 'error' });
  });

  it('refuses to start without a reachable owner connection and leaks no secrets', async () => {
    const bad = new URL(testDb.migrationUrl);
    bad.password = 'wrong-password-do-not-leak';
    bad.port = '1';
    const logged: string[] = [];
    const logger = {
      info: (m: string) => logged.push(m),
      warn: (m: string) => logged.push(m),
      error: (m: string) => logged.push(m),
    };
    const error = await startServer(config({ DATABASE_MIGRATION_URL: bad.toString() }), {
      logger,
      port: 0,
      migrationConnectTimeoutMs: 1,
    }).then(
      () => undefined,
      (err: unknown) => err as Error,
    );
    expect(error).toBeInstanceOf(Error);
    const text = [error?.message ?? '', ...logged].join('\n');
    expect(text).toContain('connect');
    expect(text).not.toContain('wrong-password-do-not-leak');
  });
});
