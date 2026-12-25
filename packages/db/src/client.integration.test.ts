import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createDb } from './client.js';
import { isDbUnavailable } from './errors.js';
import { createTestDatabase, type TestDatabase } from './testing.js';
import pg from 'pg';

let testDb: TestDatabase;
beforeAll(async () => {
  testDb = await createTestDatabase();
  await testDb.migrate();
});
afterAll(() => testDb.drop());

it('survives a connection that dies inside a transaction and works again afterwards', async () => {
  const lost = vi.fn();
  const { pool, db } = createDb(testDb.appUrl, 2, lost);
  const admin = new pg.Client({ connectionString: testDb.migrationUrl });
  await admin.connect();
  try {
    const failed = db.transaction(async (tx) => {
      const res = await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
      await admin.query('SELECT pg_terminate_backend($1)', [res.rows[0]?.pid]);
      // Without a listener on the client this is where the process would die.
      await vi.waitFor(() => expect(lost).toHaveBeenCalled());
      await tx.execute(sql`SELECT 1`);
    });
    const err: unknown = await failed.then(
      () => null,
      (e: unknown) => e,
    );
    expect(isDbUnavailable(err)).toBe(true);
    expect(lost).toHaveBeenCalledWith('57P01');
    await expect(pool.query('SELECT 1')).resolves.toMatchObject({ rowCount: 1 });
  } finally {
    await admin.end();
    await pool.end();
  }
});
