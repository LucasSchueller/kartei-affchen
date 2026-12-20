import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getAuthTables } from 'better-auth/db';
import { getTableColumns } from 'drizzle-orm';
import { createDb, schema } from '@kartei/db';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import type { Fields, Logger } from '@kartei/log';
import { createBetterAuth } from './better-auth.js';
import { invitationContext } from './context.js';
import { createPasswordHasher, type PasswordHasher } from './password.js';
import { createAuth, type AuthService, type AuthUser, type RequestMeta } from './service.js';

const PASSWORD = 'correct horse battery';
const BASE = 'http://localhost:3000';

describe('auth service on Postgres', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  let admin: ReturnType<typeof createDb>;
  let clock = new Date();
  let service: AuthService;
  let mailed: Array<{ email: string; link: string }> = [];
  let mailEnabled = false;
  const hashCalls = { hash: 0, verify: 0 };
  const logs: string[] = [];
  const seen = new Set<string>(); // secrets that must never show up in logs
  let counter = 0;

  const real = createPasswordHasher();
  const hasher: PasswordHasher = {
    hash: (p) => {
      hashCalls.hash++;
      return real.hash(p);
    },
    verify: (h, p) => {
      hashCalls.verify++;
      return real.verify(h, p);
    },
  };
  const log: Logger = {
    debug: (m, f) => logs.push(JSON.stringify({ m, f })),
    info: (m, f) => logs.push(JSON.stringify({ m, f })),
    warn: (m, f) => logs.push(JSON.stringify({ m, f })),
    error: (m, f) => logs.push(JSON.stringify({ m, f })),
    child: () => log,
  };

  const meta = (cookie: string | null = null, ip = '203.0.113.5'): RequestMeta => ({
    clientIp: ip,
    userAgent: 'vitest',
    cookie,
  });
  const cookieOf = (setCookie: string[]): string =>
    setCookie.map((c) => c.split(';')[0]).join('; ');

  async function newUser(): Promise<{ email: string; user: AuthUser; cookie: string }> {
    const email = `user${++counter}@example.org`;
    seen.add(email);
    seen.add(PASSWORD);
    const res = await service.register({ email, name: 'Test', password: PASSWORD }, meta());
    if (!res.ok) throw new Error(`register failed: ${res.error}`);
    return { email, user: res.value, cookie: cookieOf(res.setCookie) };
  }
  async function signIn(email: string, password = PASSWORD, ip?: string) {
    return service.signIn({ email, password }, meta(null, ip));
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    runtime = createDb(testDb.appUrl);
    admin = createDb(testDb.migrationUrl);
    service = createAuth({
      db: runtime.db,
      baseUrl: BASE,
      secret: 'test-secret',
      registrationMode: 'open',
      adminEmails: ['Admin@Example.org'],
      mediaDir: '/nonexistent/kartei-media',
      log,
      now: () => clock,
      hasher,
      sendResetLink: (to) => {
        if (mailEnabled) mailed.push(to);
        return Promise.resolve();
      },
    });
  });

  afterAll(async () => {
    await runtime?.pool.end();
    await admin?.pool.end();
    await testDb?.drop();
  });

  it('signs in with the right password and rejects wrong ones', async () => {
    const { email, user } = await newUser();
    const good = await signIn(email.toUpperCase());
    expect(good.ok).toBe(true);
    if (!good.ok) return;
    expect(good.value).toMatchObject({ id: user.id, email, isAdmin: false });
    expect(good.setCookie.join(';')).toContain('kartei.session_token=');
    const me = await service.me(meta(cookieOf(good.setCookie)));
    expect(me?.user.id).toBe(user.id);

    expect(await signIn(email, 'wrong password!')).toEqual({
      ok: false,
      status: 401,
      error: 'invalid_credentials',
    });
    expect(await service.me(meta(null))).toBeNull();
  });

  it('answers unknown addresses like wrong passwords and still spends a hash', async () => {
    const before = hashCalls.hash + hashCalls.verify;
    const res = await signIn('nobody@example.org');
    expect(res).toEqual({ ok: false, status: 401, error: 'invalid_credentials' });
    expect(hashCalls.hash + hashCalls.verify).toBeGreaterThan(before);
  });

  it('stores only a hash of the session token', async () => {
    const { cookie } = await newUser();
    const value = decodeURIComponent(cookie.split('=')[1] ?? '');
    const token = value.split('.')[0] ?? '';
    expect(token.length).toBeGreaterThan(20);
    const { rows } = await admin.pool.query<{ token: string }>('SELECT token FROM auth_session');
    expect(rows.some((r) => r.token === token)).toBe(false);
    expect(rows.map((r) => r.token)).toContain(createHash('sha256').update(token).digest('hex'));
    seen.add(token);
  });

  it('locks after 10 failures without a hash check, and the lock ends', async () => {
    const { email } = await newUser();
    for (let i = 0; i < 10; i++) expect((await signIn(email, 'wrong password!')).ok).toBe(false);
    const before = hashCalls.verify + hashCalls.hash;
    const locked = await signIn(email);
    expect(locked).toMatchObject({ ok: false, status: 429, error: 'locked' });
    if (!locked.ok) expect(locked.retryAfterSeconds).toBeGreaterThan(290);
    expect(hashCalls.verify + hashCalls.hash).toBe(before);

    clock = new Date(clock.getTime() + 301_000);
    expect((await signIn(email)).ok).toBe(true);
    // A successful sign-in clears the counter: 9 more failures do not lock again.
    for (let i = 0; i < 9; i++) await signIn(email, 'wrong password!');
    expect((await signIn(email)).ok).toBe(true);
  });

  it('updates the display name, rejects empty and over-long names and anonymous calls', async () => {
    const { cookie, user } = await newUser();
    const res = await service.updateProfile('  Neuer Name ', meta(cookie));
    expect(res.ok && res.value).toEqual({ ...user, name: 'Neuer Name' });
    expect((await service.me(meta(cookie)))?.user.name).toBe('Neuer Name');
    expect(await service.updateProfile('   ', meta(cookie))).toMatchObject({ status: 422 });
    expect(await service.updateProfile('x'.repeat(101), meta(cookie))).toMatchObject({
      status: 422,
    });
    expect(await service.updateProfile('Na\nme', meta(cookie))).toMatchObject({ status: 422 });
    expect(await service.updateProfile('Name', meta())).toMatchObject({ status: 401 });
    const bad = await service.register(
      { email: 'ctrl@example.org', name: 'A\u0000B', password: PASSWORD },
      meta(),
    );
    expect(bad).toMatchObject({ ok: false, status: 422, error: 'validation' });
  });

  it('lists sessions without tokens and revokes single and all other sessions', async () => {
    const { email, cookie } = await newUser();
    const second = await signIn(email, PASSWORD, '198.51.100.9');
    const third = await signIn(email);
    if (!second.ok || !third.ok) throw new Error('sign-in failed');
    const list = await service.listSessions(meta(cookie));
    expect(list.ok && list.value.length).toBe(3);
    if (!list.ok) return;
    expect(list.value.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list.value)).not.toContain('token');
    expect(list.value.every((s) => !Number.isNaN(Date.parse(s.lastActiveAt)))).toBe(true);
    expect(list.value.some((s) => s.ipAddress === '198.51.100.9')).toBe(true);

    const other = list.value.find((s) => !s.current);
    expect((await service.revokeSession(other?.id ?? '', meta(cookie))).ok).toBe(true);
    expect((await service.revokeAll(false, meta(cookie))).ok).toBe(true);
    expect(await service.me(meta(cookie))).not.toBeNull();
    expect(await service.me(meta(cookieOf(second.setCookie)))).toBeNull();
    expect(await service.me(meta(cookieOf(third.setCookie)))).toBeNull();
  });

  it('does not let one user revoke the sessions of another', async () => {
    const a = await newUser();
    const b = await newUser();
    const list = await service.listSessions(meta(b.cookie));
    if (!list.ok) throw new Error('list failed');
    expect(await service.revokeSession(list.value[0]?.id ?? '', meta(a.cookie))).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await service.me(meta(b.cookie))).not.toBeNull();
    expect(await service.revokeSession('not-a-uuid', meta(a.cookie))).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await service.signOut(meta(null))).toMatchObject({ ok: false, status: 401 });
  });

  it('drops open reset tokens when the password changes', async () => {
    const { email, cookie, user } = await newUser();
    await service.createResetLink(email);
    const count = async () =>
      Number(
        (
          await admin.pool.query<{ n: string }>(
            'SELECT count(*) AS n FROM auth_verification WHERE value = $1',
            [user.id],
          )
        ).rows[0]?.n,
      );
    expect(await count()).toBe(1);
    const res = await service.changePassword(
      { currentPassword: PASSWORD, newPassword: 'another password 2' },
      meta(cookie),
    );
    expect(res.ok).toBe(true);
    expect(await count()).toBe(0);
  });

  it('signing out everywhere ends all sessions at once', async () => {
    const { email, cookie } = await newUser();
    const other = await signIn(email);
    if (!other.ok) throw new Error('sign-in failed');
    const res = await service.revokeAll(true, meta(cookie));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.setCookie.join(';')).toMatch(/kartei\.session_token=;|Max-Age=0/i);
    expect(await service.me(meta(cookie))).toBeNull();
    expect(await service.me(meta(cookieOf(other.setCookie)))).toBeNull();
  });

  it('signs out only the current session', async () => {
    const { email, cookie } = await newUser();
    const other = await signIn(email);
    if (!other.ok) throw new Error('sign-in failed');
    expect((await service.signOut(meta(cookie))).ok).toBe(true);
    expect(await service.me(meta(cookie))).toBeNull();
    expect(await service.me(meta(cookieOf(other.setCookie)))).not.toBeNull();
  });

  it('extends the session when it is used after a day (sliding 60 days)', async () => {
    const { cookie } = await newUser();
    await admin.pool.query(
      `UPDATE auth_session SET updated_at = now() - interval '2 days', expires_at = now() + interval '10 days'`,
    );
    const me = await service.me(meta(cookie));
    expect(me?.setCookie.join(';')).toContain('kartei.session_token=');
    const { rows } = await admin.pool.query<{ days: number }>(
      `SELECT extract(epoch FROM (max(expires_at) - now())) / 86400 AS days FROM auth_session`,
    );
    expect(Number(rows[0]?.days)).toBeGreaterThan(59);
  });

  it('changing the password ends the other sessions and keeps the caller signed in', async () => {
    const { email, cookie } = await newUser();
    const other = await signIn(email);
    if (!other.ok) throw new Error('sign-in failed');

    const wrong = await service.changePassword(
      { currentPassword: 'not my password', newPassword: 'another password 1' },
      meta(cookie),
    );
    expect(wrong).toMatchObject({ ok: false, error: 'invalid_credentials' });
    expect(await service.me(meta(cookieOf(other.setCookie)))).not.toBeNull();
    expect(
      await service.changePassword({ currentPassword: PASSWORD, newPassword: 'abc' }, meta(cookie)),
    ).toMatchObject({ ok: false, error: 'weak_password' });

    seen.add('another password 1');
    const res = await service.changePassword(
      { currentPassword: PASSWORD, newPassword: 'another password 1' },
      meta(cookie),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(await service.me(meta(cookieOf(other.setCookie)))).toBeNull();
    expect(await service.me(meta(cookie))).toBeNull(); // old cookie belongs to the ended session
    expect(await service.me(meta(cookieOf(res.setCookie)))).not.toBeNull();
    expect((await signIn(email)).ok).toBe(false);
    expect((await signIn(email, 'another password 1')).ok).toBe(true);
  });

  it('resets a password once through a 30 minute link, ends sessions and clears the lock', async () => {
    const { email, cookie } = await newUser();
    for (let i = 0; i < 10; i++) await signIn(email, 'wrong password!');
    expect(await signIn(email)).toMatchObject({ error: 'locked' });

    const link = await service.createResetLink(email);
    expect(link).toMatch(/^http:\/\/localhost:3000\/passwort-neu#t=[\w-]+$/);
    const token = link?.split('#t=')[1] ?? '';
    const secondToken = ((await service.createResetLink(email)) ?? '').split('#t=')[1] ?? '';
    seen.add(token);
    seen.add(secondToken);
    const { rows } = await admin.pool.query<{ identifier: string }>(
      'SELECT identifier FROM auth_verification',
    );
    expect(rows.some((r) => r.identifier.includes(token))).toBe(false);
    await admin.pool.query(`SELECT 1`);
    const ttl = await admin.pool.query<{ minutes: number }>(
      `SELECT extract(epoch FROM (max(expires_at) - now())) / 60 AS minutes FROM auth_verification`,
    );
    expect(Number(ttl.rows[0]?.minutes)).toBeGreaterThan(29);
    expect(Number(ttl.rows[0]?.minutes)).toBeLessThanOrEqual(30);

    seen.add('brand new password');
    expect(await service.resetPassword({ token, newPassword: 'short' })).toMatchObject({
      error: 'weak_password',
    });
    expect((await service.resetPassword({ token, newPassword: 'brand new password' })).ok).toBe(
      true,
    );
    expect(await service.me(meta(cookie))).toBeNull();
    // A second link requested earlier is dead as well.
    expect(
      await service.resetPassword({ token: secondToken, newPassword: 'brand new password' }),
    ).toMatchObject({ ok: false, error: 'token_invalid' });
    expect(await service.resetPassword({ token, newPassword: 'brand new password' })).toEqual({
      ok: false,
      status: 410,
      error: 'token_invalid',
    });
    // The lock is gone although the clock did not move.
    expect((await signIn(email, 'brand new password')).ok).toBe(true);
  });

  it('rejects an expired reset token', async () => {
    const { email } = await newUser();
    const token = ((await service.createResetLink(email)) ?? '').split('#t=')[1] ?? '';
    await admin.pool.query(`UPDATE auth_verification SET expires_at = now() - interval '1 minute'`);
    expect(await service.resetPassword({ token, newPassword: 'brand new password' })).toMatchObject(
      { ok: false, error: 'token_invalid' },
    );
    expect((await signIn(email)).ok).toBe(true);
  });

  it('creates no link for unknown addresses', async () => {
    expect(await service.createResetLink('ghost@example.org')).toBeNull();
  });

  it('forgot password: silent without mail sender, mails only existing addresses', async () => {
    const { email } = await newUser();
    await admin.pool.query('DELETE FROM auth_verification');
    mailEnabled = false;
    await expect(service.forgotPassword(email)).resolves.toBeUndefined();
    expect(mailed).toHaveLength(0);

    mailEnabled = true;
    await service.forgotPassword('ghost@example.org');
    expect(mailed).toHaveLength(0);
    await service.forgotPassword(email);
    expect(mailed).toHaveLength(1);
    expect(mailed[0]?.email).toBe(email);
    expect(mailed[0]?.link).toContain('/passwort-neu#t=');
    mailed = [];
    mailEnabled = false;
  });

  it('admin addresses need an invitation even in open mode', async () => {
    const body = { email: 'ADMIN@example.org', name: 'Admin', password: PASSWORD };
    expect(await service.register(body, meta())).toEqual({
      ok: false,
      status: 410,
      error: 'invitation_invalid',
    });
    const wrong = await invitationContext.run(
      { invitationId: 'x', email: 'other@example.org' },
      () => service.register(body, meta()),
    );
    expect(wrong).toMatchObject({ ok: false, error: 'invitation_invalid' });
    const res = await invitationContext.run({ invitationId: 'x', email: 'admin@example.org' }, () =>
      service.register(body, meta()),
    );
    expect(res.ok && res.value.isAdmin).toBe(true);
    const again = await invitationContext.run(
      { invitationId: 'x', email: 'admin@example.org' },
      () => service.register({ ...body, email: 'admin@example.org' }, meta()),
    );
    expect(again).toMatchObject({ ok: false, status: 409, error: 'email_taken' });
  });

  it('in invite mode a new user needs the invitation context', async () => {
    const auth = createBetterAuth({
      db: runtime.db,
      baseUrl: BASE,
      secret: 'test-secret',
      registrationMode: 'invite',
      hasher,
      log,
      sendResetLink: null,
      adminEmails: [],
      onPasswordReset: () => Promise.resolve(),
    });
    const body = { email: 'invited@example.org', name: 'I', password: PASSWORD };
    await expect(auth.api.signUpEmail({ body })).rejects.toThrow();
    const none = await admin.pool.query(
      "SELECT 1 FROM auth_user WHERE email = 'invited@example.org'",
    );
    expect(none.rowCount).toBe(0);

    await invitationContext.run({ invitationId: 'x', email: 'someone.else@example.org' }, () =>
      expect(auth.api.signUpEmail({ body })).rejects.toThrow(),
    );
    await invitationContext.run({ invitationId: 'x', email: body.email }, () =>
      auth.api.signUpEmail({ body }),
    );
    const row = await admin.pool.query<{ email_verified: boolean }>(
      "SELECT email_verified FROM auth_user WHERE email = 'invited@example.org'",
    );
    expect(row.rows[0]?.email_verified).toBe(true);

    const refused = await createAuth({
      db: runtime.db,
      baseUrl: BASE,
      secret: 'test-secret',
      registrationMode: 'invite',
      adminEmails: [],
      mediaDir: '/nonexistent/kartei-media',
      log,
      hasher,
    }).register({ email: 'x@example.org', name: 'X', password: PASSWORD }, meta());
    expect(refused).toMatchObject({ ok: false, error: 'invitation_invalid' });
  });

  it('matches the Better Auth tables with the Drizzle schema', () => {
    const auth = createBetterAuth({
      db: runtime.db,
      baseUrl: BASE,
      secret: 'test-secret',
      registrationMode: 'open',
      hasher,
      log,
      sendResetLink: null,
      adminEmails: [],
      onPasswordReset: () => Promise.resolve(),
    });
    const tables = getAuthTables(auth.options);
    const drizzleTables: Record<string, object> = schema.authSchema;
    // The passkey plugin's model must be part of the comparison (ADR 0020 section 5).
    expect(Object.keys(tables)).toContain('passkey');
    for (const [name, table] of Object.entries(tables)) {
      const drizzleTable = drizzleTables[name];
      expect(drizzleTable, `table ${name}`).toBeDefined();
      if (!drizzleTable) continue;
      const columns = getTableColumns(drizzleTable as typeof schema.authUser);
      for (const [key, field] of Object.entries(table.fields)) {
        const column = (columns as Record<string, { notNull: boolean } | undefined>)[
          field.fieldName ?? key
        ];
        expect(column, `${name}.${key}`).toBeDefined();
        // Optional in the model: nullable, or NOT NULL with a database default (never stricter
        // without a default, or an insert that omits the field would fail).
        const optional = field.required === false;
        const col = column as { notNull: boolean; hasDefault: boolean } | undefined;
        const ok = optional ? col?.notNull !== true || col.hasDefault : col?.notNull === true;
        expect(ok, `${name}.${key} nullability`).toBe(true);
      }
    }
  });

  it('never writes addresses, passwords, tokens or SQL into the logs', () => {
    const text = logs.join('\n');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of seen) expect(text).not.toContain(secret);
    expect(text).not.toContain('Failed query');
    expect(text).not.toContain('203.0.113.5');
    const fields: Fields[] = logs.map((l) => (JSON.parse(l) as { f?: Fields }).f ?? {});
    expect(fields.length).toBe(logs.length);
  });
});
