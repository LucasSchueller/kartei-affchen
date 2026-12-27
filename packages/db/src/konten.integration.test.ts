import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, withUser } from './client.js';
import { RLS_EXEMPT } from './rls.js';
import * as schema from './schema/index.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

const authTables = {
  auth_user: schema.authUser,
  auth_session: schema.authSession,
  auth_account: schema.authAccount,
  auth_verification: schema.authVerification,
  auth_invitation: schema.authInvitation,
  auth_rate_limit: schema.authRateLimit,
  auth_lockout: schema.authLockout,
  auth_deleted_user: schema.authDeletedUser,
  auth_passkey: schema.authPasskey,
  auth_connector_grant: schema.authConnectorGrant,
  auth_connector_code: schema.authConnectorCode,
  auth_connector_token: schema.authConnectorToken,
};

describe('account tables (ADR 0012)', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  const userA = randomUUID();
  const userB = randomUUID();
  const inFuture = new Date(Date.now() + 3_600_000);

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    runtime = createDb(testDb.appUrl);
    // Probe table following the pattern for future user data: FK with cascade plus RLS.
    const admin = createDb(testDb.migrationUrl);
    try {
      await admin.pool.query(
        `CREATE TABLE probe (id serial PRIMARY KEY, note text NOT NULL,
           user_id uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE);
         ALTER TABLE probe ENABLE ROW LEVEL SECURITY;
         CREATE POLICY probe_owner ON probe TO kartei_app
           USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());`,
      );
    } finally {
      await admin.pool.end();
    }
    const { db } = runtime;
    await db.insert(schema.authUser).values([
      { id: userA, name: 'A', email: 'a@example.test' },
      { id: userB, name: 'B', email: 'b@example.test' },
    ]);
    for (const [user, note] of [
      [userA, 'a1'],
      [userA, 'a2'],
      [userB, 'b1'],
    ] as const) {
      await withUser(db, user, (tx) =>
        tx.execute(sql`INSERT INTO probe (user_id, note) VALUES (${user}, ${note})`),
      );
    }
  });
  afterAll(async () => {
    await runtime.pool.end();
    await testDb.drop();
  });

  it('lets kartei_app read and write every account table', async () => {
    const res = await runtime.pool.query<{ relname: string; privs: number }>(
      `SELECT c.relname,
         (SELECT count(*)::int FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS priv
            WHERE has_table_privilege('kartei_app', c.oid, priv)) AS privs
       FROM pg_class c WHERE c.relname = ANY ($1) AND c.relkind = 'r'`,
      [Object.keys(authTables)],
    );
    expect(res.rows.map((r) => r.relname).sort()).toEqual(Object.keys(authTables).sort());
    for (const r of res.rows) expect(r.privs, r.relname).toBe(4);
    expect(Object.keys(authTables).every((t) => t in RLS_EXEMPT)).toBe(true);
  });

  it('cascades a user delete through sessions, accounts and RLS-protected rows without app.user_id', async () => {
    const { db } = runtime;
    await db.insert(schema.authSession).values({
      id: randomUUID(),
      token: 't-a',
      userId: userA,
      expiresAt: inFuture,
    });
    await db.insert(schema.authAccount).values({
      id: randomUUID(),
      accountId: userA,
      providerId: 'credential',
      userId: userA,
    });
    await db.insert(schema.authPasskey).values({
      id: randomUUID(),
      publicKey: 'pk',
      userId: userA,
      credentialID: 'cred-a',
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
    });
    const invitation = randomUUID();
    await db.insert(schema.authInvitation).values({
      id: invitation,
      email: 'new@example.test',
      tokenHash: 'hash-1',
      createdBy: userA,
      usedBy: userA,
      expiresAt: inFuture,
    });

    await db.delete(schema.authUser).where(eq(schema.authUser.id, userA));

    expect(await db.select().from(schema.authSession)).toHaveLength(0);
    expect(await db.select().from(schema.authAccount)).toHaveLength(0);
    expect(await db.select().from(schema.authPasskey)).toHaveLength(0);
    // Invitations survive, the references are cleared.
    const [inv] = await db.select().from(schema.authInvitation);
    expect(inv).toMatchObject({ id: invitation, createdBy: null, usedBy: null });
    // Without app.user_id the probe is invisible; with user B only B's row remains.
    await expect(db.execute(sql`SELECT 1 FROM probe`)).resolves.toMatchObject({ rowCount: 0 });
    const left = await withUser(db, userB, (tx) => tx.execute(sql`SELECT note FROM probe`));
    expect(left.rows).toEqual([{ note: 'b1' }]);
    const gone = await withUser(db, userA, (tx) => tx.execute(sql`SELECT note FROM probe`));
    expect(gone.rows).toEqual([]);
    // Admin view: exactly user A's rows were deleted.
    const admin = createDb(testDb.migrationUrl);
    try {
      const all = await admin.pool.query('SELECT user_id FROM probe');
      expect(all.rows).toEqual([{ user_id: userB }]);
    } finally {
      await admin.pool.end();
    }
  });

  it('rejects e-mail addresses with upper case', async () => {
    await expect(
      runtime.db
        .insert(schema.authUser)
        .values({ id: randomUUID(), name: 'C', email: 'Mixed@example.test' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
  });
});
