import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client.js';
import { migrationsFolder } from './migrate.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

// Scenario 14 for 0004_passkeys: the migration only adds a table, so a database at the state of
// 0003 (and the previous image) keeps working before and after it.
describe('0004_passkeys on a database at the state of 0003', () => {
  let testDb: TestDatabase;
  let tmp: string;
  let before: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    tmp = mkdtempSync(path.join(tmpdir(), 'kartei-0003-'));
    before = path.join(tmp, 'migrations');
    cpSync(migrationsFolder, before, { recursive: true });
    const journalPath = path.join(before, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: Array<{ tag: string }>;
    };
    journal.entries = journal.entries.filter((e) => e.tag !== '0004_passkeys');
    writeFileSync(journalPath, JSON.stringify(journal));
  });
  afterAll(async () => {
    rmSync(tmp, { recursive: true, force: true });
    await testDb.drop();
  });

  it('adds auth_passkey, keeps existing accounts and cascades on user delete', async () => {
    await testDb.migrate({ migrationsFolder: before });
    const app = createDb(testDb.appUrl);
    try {
      const none = await app.pool.query("SELECT to_regclass('public.auth_passkey') AS t");
      expect(none.rows[0]).toEqual({ t: null });
      const id = '0194c0de-0000-7000-8000-000000000001';
      await app.pool.query(
        "INSERT INTO auth_user (id, name, email) VALUES ($1, 'A', 'a@example.test')",
        [id],
      );

      await testDb.migrate();

      const users = await app.pool.query('SELECT id FROM auth_user');
      expect(users.rows).toEqual([{ id }]);
      // The runtime role can use the new table (default privileges), the old code never touches it.
      await app.pool.query(
        `INSERT INTO auth_passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
         VALUES ('0194c0de-0000-7000-8000-000000000002', 'k', $1, 'c1', 0, 'singleDevice', false)`,
        [id],
      );
      await expect(
        app.pool.query(
          `INSERT INTO auth_passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
           VALUES ('0194c0de-0000-7000-8000-000000000003', 'k', $1, 'c1', 0, 'singleDevice', false)`,
          [id],
        ),
      ).rejects.toThrow(/auth_passkey_credential_id_key/);
      await app.pool.query('DELETE FROM auth_user WHERE id = $1', [id]);
      const left = await app.pool.query('SELECT 1 FROM auth_passkey');
      expect(left.rowCount).toBe(0);
    } finally {
      await app.pool.end();
    }
  });
});
