import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, withUser } from './client.js';
import { RLS_EXEMPT, RLS_RIGHTS_EXCEPTIONS } from './rls.js';
import * as schema from './schema/index.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

const HASH = 'a'.repeat(64);
const SYNC_TABLES = ['sync_record', 'sync_review_log', 'sync_device'];
const MEDIA_TABLES = ['media_blobs', 'media_uploads'];

describe('sync and media tables (ADR 0017 section 7, ADR 0018 section 3)', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  const userA = randomUUID();
  const userB = randomUUID();

  const insertSync = (tx: Parameters<Parameters<typeof withUser>[2]>[0], user: string) =>
    tx.execute(sql`
      WITH r AS (
        INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq)
        VALUES (${user}, 'notes', ${randomUUID()}, '{}', '{}', nextval('sync_seq')) RETURNING 1),
      l AS (
        INSERT INTO sync_review_log (user_id, id, card_id, data, server_seq)
        VALUES (${user}, ${randomUUID()}, ${randomUUID()}, '{}', nextval('sync_seq')) RETURNING 1),
      d AS (
        INSERT INTO sync_device (user_id, device_id) VALUES (${user}, ${randomUUID()}) RETURNING 1),
      b AS (
        INSERT INTO media_blobs (user_id, hash, size, mime) VALUES (${user}, ${HASH}, 10, 'image/png') RETURNING 1)
      INSERT INTO media_uploads (user_id, hash, length, mime, expires_at)
      VALUES (${user}, ${HASH}, 10, 'image/png', now() + interval '1 day')`);

  const count = (tx: Parameters<Parameters<typeof withUser>[2]>[0], table: string) =>
    tx
      .execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)}`)
      .then((r) => (r.rows[0] as { n: number }).n);

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    runtime = createDb(testDb.appUrl);
    await runtime.db.insert(schema.authUser).values([
      { id: userA, name: 'A', email: 'a@example.test' },
      { id: userB, name: 'B', email: 'b@example.test' },
    ]);
    await withUser(runtime.db, userA, (tx) => insertSync(tx, userA));
    await withUser(runtime.db, userB, (tx) => insertSync(tx, userB));
  });
  afterAll(async () => {
    await runtime.pool.end();
    await testDb.drop();
  });

  it('RLS: user B sees only own rows in every new table (ADR 0017 s7, ADR 0018 s3)', async () => {
    for (const table of [...SYNC_TABLES, ...MEDIA_TABLES]) {
      await expect(
        withUser(runtime.db, userB, (tx) => count(tx, table)),
        table,
      ).resolves.toBe(1);
      const rows = await withUser(runtime.db, userB, (tx) =>
        tx.execute(sql`SELECT user_id FROM ${sql.identifier(table)}`),
      );
      expect(
        rows.rows.every((r) => (r as { user_id: string }).user_id === userB),
        table,
      ).toBe(true);
    }
    // without app.user_id nothing is visible at all
    for (const table of [...SYNC_TABLES, ...MEDIA_TABLES]) {
      const res = await runtime.pool.query(`SELECT 1 FROM ${table}`);
      expect(res.rowCount, table).toBe(0);
    }
  });

  it('RLS: user B cannot insert rows for user A (ADR 0017 s7, ADR 0018 s3)', async () => {
    const attempts: Record<string, string> = {
      sync_record: `INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq)
                    VALUES ('${userA}', 'notes', '${randomUUID()}', '{}', '{}', 1)`,
      sync_review_log: `INSERT INTO sync_review_log (user_id, id, card_id, data, server_seq)
                    VALUES ('${userA}', '${randomUUID()}', '${randomUUID()}', '{}', 1)`,
      sync_device: `INSERT INTO sync_device (user_id, device_id) VALUES ('${userA}', '${randomUUID()}')`,
      media_blobs: `INSERT INTO media_blobs (user_id, hash, size, mime)
                    VALUES ('${userA}', '${'b'.repeat(64)}', 1, 'image/png')`,
      media_uploads: `INSERT INTO media_uploads (user_id, hash, length, mime, expires_at)
                    VALUES ('${userA}', '${'b'.repeat(64)}', 1, 'image/png', now())`,
    };
    for (const [table, stmt] of Object.entries(attempts)) {
      const err = await withUser(runtime.db, userB, (tx) => tx.execute(sql.raw(stmt))).catch(
        (e: unknown) => e as Error,
      );
      expect((err as Error).cause, table).toMatchObject({ code: '42501' });
    }
    // and B cannot change or delete A's rows (they are invisible, so zero rows are affected)
    const res = await withUser(runtime.db, userB, async (tx) => {
      await tx.execute(sql`UPDATE sync_record SET purged = true WHERE user_id = ${userA}`);
      return tx.execute(sql`DELETE FROM media_blobs WHERE user_id = ${userA}`);
    });
    expect(res.rowCount).toBe(0);
    await expect(withUser(runtime.db, userA, (tx) => count(tx, 'media_blobs'))).resolves.toBe(1);
  });

  it('sync_record and sync_review_log draw from one shared sequence (ADR 0017 s7)', async () => {
    const seqs = await withUser(runtime.db, userA, async (tx) => {
      const rec = await tx.execute(
        sql`INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq)
            VALUES (${userA}, 'notes', ${randomUUID()}, '{}', '{}', nextval('sync_seq')) RETURNING server_seq`,
      );
      const log = await tx.execute(
        sql`INSERT INTO sync_review_log (user_id, id, card_id, data, server_seq)
            VALUES (${userA}, ${randomUUID()}, ${randomUUID()}, '{}', nextval('sync_seq')) RETURNING server_seq`,
      );
      const rec2 = await tx.execute(
        sql`INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq)
            VALUES (${userA}, 'notes', ${randomUUID()}, '{}', '{}', nextval('sync_seq')) RETURNING server_seq`,
      );
      return [rec, log, rec2].map((r) => Number((r.rows[0] as { server_seq: string }).server_seq));
    });
    expect(seqs[1]).toBe(seqs[0]! + 1);
    expect(seqs[2]).toBe(seqs[1]! + 1);
  });

  it('sync_server holds exactly one instance id that kartei_app can read but not change (ADR 0017 s7)', async () => {
    const res = await runtime.pool.query<{ instance_id: string }>('SELECT * FROM sync_server');
    expect(res.rows).toHaveLength(1);
    await expect(
      runtime.pool.query('UPDATE sync_server SET instance_id = gen_random_uuid()'),
    ).rejects.toMatchObject({
      code: '42501',
    });
    await expect(
      runtime.pool.query('INSERT INTO sync_server (singleton) VALUES (false)'),
    ).rejects.toMatchObject({
      code: '42501',
    });
    await expect(runtime.pool.query('DELETE FROM sync_server')).rejects.toMatchObject({
      code: '42501',
    });
    expect('sync_server' in RLS_EXEMPT && 'maintenance_runs' in RLS_EXEMPT).toBe(true);
  });

  it('table checks reject malformed hashes and sizes (ADR 0018 s3)', async () => {
    const bad = (hash: string, size: number) =>
      withUser(runtime.db, userA, (tx) =>
        tx.execute(
          sql`INSERT INTO media_blobs (user_id, hash, size, mime) VALUES (${userA}, ${hash}, ${size}, 'image/png')`,
        ),
      );
    await expect(bad('A'.repeat(64), 1)).rejects.toMatchObject({ cause: { code: '23514' } });
    await expect(bad('abc', 1)).rejects.toMatchObject({ cause: { code: '23514' } });
    await expect(bad('c'.repeat(64), 0)).rejects.toMatchObject({ cause: { code: '23514' } });
  });

  it('sync_purge_deleted turns old tombstones into small markers with a new number (ADR 0017 s7)', async () => {
    const old = randomUUID();
    const fresh = randomUUID();
    const admin = createDb(testDb.migrationUrl);
    try {
      const hlc = { h: '0000000000001-00000-dev', v: '2026-01-01T00:00:00.000Z' };
      for (const [id, days] of [
        [old, 91],
        [fresh, 10],
      ] as const) {
        await admin.pool.query(
          `INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq, deleted_since)
           VALUES ($1, 'notes', $2, $3, $4, nextval('sync_seq'), now() - make_interval(days => $5))`,
          [
            userA,
            id,
            JSON.stringify({ id, front: 'secret', deletedAt: hlc.v }),
            JSON.stringify({ front: { h: hlc.h, v: 'secret' }, deletedAt: hlc }),
            days,
          ],
        );
      }
    } finally {
      await admin.pool.end();
    }
    const purged = await withUser(runtime.db, userA, (tx) =>
      tx.execute(sql`SELECT sync_purge_deleted(90) AS n`),
    );
    expect(Number((purged.rows[0] as { n: string }).n)).toBe(1);

    const rows = await withUser(runtime.db, userA, (tx) =>
      tx.execute(
        sql`SELECT id, data, field_hlc, purged, server_seq FROM sync_record WHERE id IN (${old}, ${fresh})`,
      ),
    );
    const byId = new Map(rows.rows.map((r) => [r['id'] as string, r] as const));
    expect(byId.get(old)).toMatchObject({
      purged: true,
      data: { id: old, deletedAt: '2026-01-01T00:00:00.000Z' },
      field_hlc: { deletedAt: { h: '0000000000001-00000-dev' } },
    });
    expect(Object.keys(byId.get(old)!['data'] as object).sort()).toEqual(['deletedAt', 'id']);
    expect(Object.keys(byId.get(old)!['field_hlc'] as object)).toEqual(['deletedAt']);
    expect(byId.get(fresh)).toMatchObject({ purged: false });
    expect((byId.get(fresh)!['data'] as { front?: string }).front).toBe('secret');
    expect(Number(byId.get(old)!['server_seq'])).toBeGreaterThan(
      Number(byId.get(fresh)!['server_seq']),
    );

    // a second run finds nothing, invalid arguments are refused
    const second = await withUser(runtime.db, userA, (tx) =>
      tx.execute(sql`SELECT sync_purge_deleted(90) AS n`),
    );
    expect(Number((second.rows[0] as { n: string }).n)).toBe(0);
    await expect(
      withUser(runtime.db, userA, (tx) => tx.execute(sql`SELECT sync_purge_deleted(0)`)),
    ).rejects.toBeDefined();
    // lower bound: 29 days is refused, 30 is accepted
    await expect(
      withUser(runtime.db, userA, (tx) => tx.execute(sql`SELECT sync_purge_deleted(29)`)),
    ).rejects.toBeDefined();
    await expect(
      withUser(runtime.db, userA, (tx) => tx.execute(sql`SELECT sync_purge_deleted(30)`)),
    ).resolves.toBeDefined();
  });

  it('kartei_app cannot delete from the append-only sync tables (ADR 0017 s7)', async () => {
    expect(RLS_RIGHTS_EXCEPTIONS).toEqual({
      sync_record: ['DELETE'],
      sync_review_log: ['DELETE'],
    });
    for (const table of ['sync_record', 'sync_review_log']) {
      await expect(
        withUser(runtime.db, userA, (tx) =>
          tx.execute(sql.raw(`DELETE FROM ${table} WHERE user_id = '${userA}'`)),
        ),
        table,
      ).rejects.toMatchObject({ cause: { code: '42501' } });
    }
  });

  it('deleting an account cascades into all new tables, even without app.user_id (ADR 0017 s7, ADR 0018 s3)', async () => {
    await runtime.pool.query('DELETE FROM auth_user WHERE id = $1', [userA]);
    const admin = createDb(testDb.migrationUrl);
    try {
      for (const table of [...SYNC_TABLES, ...MEDIA_TABLES]) {
        const res = await admin.pool.query<{ a: number; b: number }>(
          `SELECT count(*) FILTER (WHERE user_id = $1)::int AS a,
                  count(*) FILTER (WHERE user_id = $2)::int AS b FROM ${table}`,
          [userA, userB],
        );
        expect(res.rows[0]!.a, table).toBe(0);
        expect(res.rows[0]!.b, table).toBeGreaterThan(0);
      }
    } finally {
      await admin.pool.end();
    }
  });
});
