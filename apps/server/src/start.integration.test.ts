import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '@kartei/db';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { createServerLogger } from './logging.js';
import { startServer, type RunningServer } from './start.js';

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
    await testDb.drop().catch((e: unknown) => {
      console.warn('test database cleanup failed', e);
    });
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

  it('registers the account routes only with ACCOUNTS_ENABLED and a complete configuration', async () => {
    const auth = {
      BASE_URL: 'http://localhost:3000',
      AUTH_SECRET: 'z'.repeat(32),
      ADMIN_EMAILS: 'admin@example.org',
    };
    const me = async (r: RunningServer) => {
      const res = await fetch(`http://127.0.0.1:${String(r.port)}/api/auth/me`);
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    // Variables complete but not switched on: off, answered with 503 instead of a 404.
    running = await startServer(config(auth), { port: 0 });
    expect((await health(running)).body['accounts']).toBe(false);
    expect(await me(running)).toEqual({ status: 503, body: { error: 'auth_unconfigured' } });
    await running.close();
    // Switched on but incomplete: still off.
    running = await startServer(config({ ACCOUNTS_ENABLED: 'true', BASE_URL: auth.BASE_URL }), {
      port: 0,
    });
    expect((await health(running)).body['accounts']).toBe(false);
    expect((await me(running)).status).toBe(503);
    await running.close();
    // Both: on.
    running = await startServer(config({ ...auth, ACCOUNTS_ENABLED: 'true' }), { port: 0 });
    expect((await health(running)).body['accounts']).toBe(true);
    expect(await me(running)).toMatchObject({
      status: 200,
      body: { user: null, server: { registrationMode: 'invite', mail: false } },
    });
  });

  it('offers the connector with accounts unless CONNECTOR_ENABLED is false', async () => {
    const accounts = {
      BASE_URL: 'http://localhost:3000',
      AUTH_SECRET: 'z'.repeat(32),
      ADMIN_EMAILS: 'admin@example.org',
      ACCOUNTS_ENABLED: 'true',
    };
    const probe = async (r: RunningServer) => {
      const base = `http://127.0.0.1:${String(r.port)}`;
      const me = (await (await fetch(`${base}/api/auth/me`)).json()) as {
        server: { connector: boolean };
      };
      return {
        offered: me.server.connector,
        mcp: (await fetch(`${base}/mcp`, { method: 'POST' })).status,
        metadata: (await fetch(`${base}/.well-known/oauth-authorization-server`)).status,
      };
    };
    running = await startServer(config(accounts), { port: 0 });
    expect(await probe(running)).toEqual({ offered: true, mcp: 401, metadata: 200 });
    await running.close();
    running = await startServer(config({ ...accounts, CONNECTOR_ENABLED: 'false' }), { port: 0 });
    expect(await probe(running)).toEqual({ offered: false, mcp: 404, metadata: 404 });
  });

  it('migrates before listening, reports the database as ok, and 503 once it is gone', async () => {
    running = await startServer(config(), { port: 0, databaseTimeoutMs: 3000 });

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
    const log = createServerLogger('debug', (l) => logged.push(l));
    const error = await startServer(config({ DATABASE_MIGRATION_URL: bad.toString() }), {
      log,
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
