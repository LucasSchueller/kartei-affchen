import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDatabase, createDb, withUser } from './client.js';
import { migrationsFolder } from './migrate.js';
import { RLS_EXEMPT, RLS_RIGHTS_EXCEPTIONS } from './rls.js';
import { createTestDatabase, TEST_APP_PASSWORD, type TestDatabase } from './testing.js';

const MIGRATION_COUNT = readdirSync(migrationsFolder).filter((f) => f.endsWith('.sql')).length;

async function query<T extends pg.QueryResultRow>(
  url: string,
  text: string,
  params: unknown[] = [],
) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    await client.end();
  }
}

describe('runMigrations', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });
  afterAll(async () => {
    await testDb.drop();
  });

  it('migrates an empty database, then a second run changes nothing', async () => {
    await testDb.migrate();
    const first = await query(
      testDb.migrationUrl,
      'SELECT id, hash FROM drizzle.__drizzle_migrations',
    );
    expect(first).toHaveLength(MIGRATION_COUNT);
    await testDb.migrate();
    const second = await query(
      testDb.migrationUrl,
      'SELECT id, hash FROM drizzle.__drizzle_migrations',
    );
    expect(second).toEqual(first);
  });

  it('survives two parallel runs (advisory lock)', async () => {
    const other = await createTestDatabase();
    try {
      await Promise.all([other.migrate(), other.migrate()]);
      const rows = await query(other.migrationUrl, 'SELECT 1 FROM drizzle.__drizzle_migrations');
      expect(rows).toHaveLength(MIGRATION_COUNT);
    } finally {
      await other.drop();
    }
  });

  it('creates kartei_app without superuser or BYPASSRLS and lets it log in', async () => {
    await testDb.migrate();
    const [role] = await query<{ rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }>(
      testDb.migrationUrl,
      "SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 'kartei_app'",
    );
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcanlogin: true });
    const [me] = await query<{ current_user: string }>(testDb.appUrl, 'SELECT current_user');
    expect(me?.current_user).toBe('kartei_app');
  });

  it('keeps kartei_app away from migration tables and DDL', async () => {
    await testDb.migrate();
    await expect(query(testDb.appUrl, 'DELETE FROM drizzle.__drizzle_migrations')).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      query(testDb.appUrl, 'SELECT * FROM drizzle.__drizzle_migrations'),
    ).rejects.toThrow(/permission denied/);
    await expect(query(testDb.appUrl, 'CREATE TABLE public.nope (id int)')).rejects.toThrow(
      /permission denied/,
    );
  });

  it('updates the role password on every start', async () => {
    await testDb.migrate();
    const changed = new URL(testDb.appUrl);
    changed.password = 'another-password';
    try {
      await testDb.migrate({ appUrl: changed.toString() });
      await expect(query(testDb.appUrl, 'SELECT 1')).rejects.toThrow(
        /password authentication failed/,
      );
      await expect(query(changed.toString(), 'SELECT 1')).resolves.toBeDefined();
    } finally {
      await testDb.migrate(); // restore the shared test password
    }
    await expect(query(testDb.appUrl, 'SELECT 1')).resolves.toBeDefined();
  });

  it('rejects non-ASCII passwords without echoing them', async () => {
    const u = new URL(testDb.appUrl);
    u.password = encodeURIComponent('pässwörd');
    const err = await testDb.migrate({ appUrl: u.toString() }).catch((e: unknown) => e as Error);
    expect((err as Error).message).toMatch(/step "config"/);
    expect((err as Error).message).not.toContain('pässwörd');
  });

  it('releases the lock and leaves no partial migration after a failure', async () => {
    const fresh = await createTestDatabase();
    const broken = mkdtempSync(path.join(tmpdir(), 'kartei-broken-'));
    try {
      mkdirSync(path.join(broken, 'meta'));
      writeFileSync(
        path.join(broken, 'meta', '_journal.json'),
        JSON.stringify({
          version: '7',
          dialect: 'postgresql',
          entries: [{ idx: 0, version: '7', when: 1, tag: '0000_bad', breakpoints: true }],
        }),
      );
      writeFileSync(
        path.join(broken, '0000_bad.sql'),
        'CREATE TABLE half_done (id int);--> statement-breakpoint\nSELECT FROM FROM nowhere;',
      );
      await expect(fresh.migrate({ migrationsFolder: broken })).rejects.toThrow(/step "migrate"/);
    } finally {
      rmSync(broken, { recursive: true, force: true });
    }
    const locks = await query(
      fresh.migrationUrl,
      "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = 727100001",
    );
    expect(locks).toHaveLength(0);
    await fresh.migrate();
    const half = await query(fresh.migrationUrl, "SELECT to_regclass('public.half_done') AS t");
    expect(half[0]).toEqual({ t: null });
    await fresh.drop();
  });

  it('refuses TEST_DATABASE_URL with query parameters', async () => {
    const saved = process.env['TEST_DATABASE_URL'];
    process.env['TEST_DATABASE_URL'] =
      'postgres://postgres:x@127.0.0.1:5432/postgres?host=db.example.com';
    try {
      await expect(createTestDatabase()).rejects.toThrow(/query parameters/);
    } finally {
      if (saved === undefined) delete process.env['TEST_DATABASE_URL'];
      else process.env['TEST_DATABASE_URL'] = saved;
    }
  });

  it('fails clearly without leaking secrets', async () => {
    const wrongUser = new URL(testDb.appUrl);
    wrongUser.username = 'someone_else';
    await expect(testDb.migrate({ appUrl: wrongUser.toString() })).rejects.toThrow(/step "config"/);

    const noPassword = new URL(testDb.appUrl);
    noPassword.password = '';
    await expect(testDb.migrate({ appUrl: noPassword.toString() })).rejects.toThrow(
      /step "config"/,
    );

    const unreachable = new URL(testDb.migrationUrl);
    unreachable.port = '1';
    const err = await testDb
      .migrate({ migrationUrl: unreachable.toString(), connectTimeoutMs: 100 })
      .catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/step "connect"/);
    expect((err as Error).message).not.toContain(TEST_APP_PASSWORD);
    expect((err as Error).message).not.toContain('postgres://');
  });
});

describe('row level security and withUser', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  const userA = randomUUID();
  const userB = randomUUID();

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    // Probe table following the ADR pattern (what ownedByUser() declares).
    await query(
      testDb.migrationUrl,
      `CREATE TABLE probe (id serial PRIMARY KEY, user_id uuid NOT NULL, note text NOT NULL);
       ALTER TABLE probe ENABLE ROW LEVEL SECURITY;
       CREATE POLICY probe_owner ON probe TO kartei_app
         USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
       INSERT INTO probe (user_id, note) VALUES ('${userA}', 'a'), ('${userB}', 'b');`,
    );
    runtime = createDb(testDb.appUrl);
  });
  afterAll(async () => {
    await runtime.pool.end();
    await testDb.drop();
  });

  it('sets app.user_id inside the transaction only', async () => {
    const seen = await withUser(runtime.db, userA, async (tx) => {
      const res = await tx.execute<{ v: string }>(sql`SELECT current_setting('app.user_id') AS v`);
      return res.rows[0]?.v;
    });
    expect(seen).toBe(userA);
    const [after] = await query<{ v: string | null }>(
      testDb.appUrl,
      "SELECT NULLIF(current_setting('app.user_id', true), '') AS v",
    );
    expect(after?.v).toBeNull();
  });

  it('does not leak app.user_id to the next user of the same connection', async () => {
    const single = createDb(testDb.appUrl, 1);
    try {
      await withUser(single.db, userA, async (tx) => (await tx.execute(sql`SELECT 1`)).rows);
      const res = await single.db.execute<{ v: string | null }>(
        sql`SELECT NULLIF(current_setting('app.user_id', true), '') AS v`,
      );
      expect(res.rows[0]?.v).toBeNull();
      const rows = await single.db.execute(sql`SELECT * FROM probe`);
      expect(rows.rows).toHaveLength(0);
    } finally {
      await single.pool.end();
    }
  });

  it('rejects non-UUID user ids', async () => {
    await expect(
      withUser(runtime.db, "x'; DROP TABLE probe;--", () => Promise.resolve(1)),
    ).rejects.toThrow(/UUID/);
  });

  it('shows no rows without user, and only own rows with a user', async () => {
    const none = await runtime.db.execute(sql`SELECT * FROM probe`);
    expect(none.rows).toHaveLength(0);
    const own = await withUser(
      runtime.db,
      userA,
      async (tx) => (await tx.execute(sql`SELECT note FROM probe`)).rows,
    );
    expect(own).toEqual([{ note: 'a' }]);
    const stranger = await withUser(
      runtime.db,
      randomUUID(),
      async (tx) => (await tx.execute(sql`SELECT * FROM probe`)).rows,
    );
    expect(stranger).toHaveLength(0);
  });

  it('refuses writing rows of another user', async () => {
    const err = await withUser(runtime.db, userA, (tx) =>
      tx.execute(sql`INSERT INTO probe (user_id, note) VALUES (${userB}, 'x')`),
    ).catch((e: unknown) => e as Error);
    // Drizzle wraps the Postgres error; the original is in `cause`.
    expect((err as Error).cause).toMatchObject({ code: '42501' });
    await expect(
      withUser(runtime.db, userA, (tx) =>
        tx.execute(sql`INSERT INTO probe (user_id, note) VALUES (${userA}, 'ok')`),
      ),
    ).resolves.toBeDefined();
  });

  it('every public table has RLS, a policy for kartei_app and the four rights (or is exempt)', async () => {
    const tables = await query<{
      relname: string;
      relrowsecurity: boolean;
      policies: number;
      privs: number;
    }>(
      testDb.migrationUrl,
      `SELECT c.relname, c.relrowsecurity,
         (SELECT count(*)::int FROM pg_policies p
            WHERE p.schemaname = 'public' AND p.tablename = c.relname AND 'kartei_app' = ANY (p.roles)) AS policies,
         (SELECT count(*)::int FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS priv
            WHERE has_table_privilege('kartei_app', c.oid, priv)) AS privs
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`,
    );
    expect(tables.map((t) => t.relname)).toContain('probe');
    for (const t of tables) {
      if (t.relname in RLS_EXEMPT) continue;
      expect(t, t.relname).toMatchObject({
        relrowsecurity: true,
        privs: 4 - (RLS_RIGHTS_EXCEPTIONS[t.relname]?.length ?? 0),
      });
      expect(t.policies, t.relname).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('checkDatabase', () => {
  it('reports ok for a working pool and not ok for an unreachable one', async () => {
    const testDb = await createTestDatabase();
    try {
      await testDb.migrate();
      const { pool } = createDb(testDb.appUrl);
      await expect(checkDatabase(pool)).resolves.toEqual({ ok: true });
      await pool.end();
      await expect(checkDatabase(pool)).resolves.toEqual({ ok: false });

      const bad = new URL(testDb.appUrl);
      bad.port = '1';
      const { pool: badPool } = createDb(bad.toString());
      await expect(checkDatabase(badPool, 500)).resolves.toEqual({ ok: false });
      await badPool.end();
    } finally {
      await testDb.drop();
    }
  });
});
