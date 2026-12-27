import { randomUUID } from 'node:crypto';
import { createPasswordHasher, PasswordBusyError, type PasswordHasher } from '@kartei/auth';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requireAdmin, requireUser, userTx } from './require-user.js';
import { createHarness, PASSWORD, type Harness, type Reply } from './harness.testing.js';

const NEW_PASSWORD = 'another long passphrase';
let busy = false;

describe('/api/auth routes on Postgres', () => {
  let h: Harness;
  let n = 0;
  const fresh = (): string => `user${String(++n)}@example.org`;

  beforeAll(async () => {
    // Hasher that can be switched to "queue full" (PasswordBusyError) for one test.
    const inner: PasswordHasher = createPasswordHasher();
    const hasher: PasswordHasher = {
      hash: (p) => inner.hash(p),
      verify: (hash, p) => (busy ? Promise.reject(new PasswordBusyError()) : inner.verify(hash, p)),
    };
    h = await createHarness({
      hasher,
      configure: (app, { auth, db }) => {
        app.get('/api/probe/mine', requireUser(auth), async (c) =>
          c.json({
            rows: await userTx(
              c,
              db,
              async (tx) => (await tx.execute(sql`SELECT note FROM probe`)).rows,
            ),
          }),
        );
        app.get('/api/probe/admin', requireAdmin(auth), (c) => c.json({ ok: true }));
      },
    });
    await h.owner.pool.query(
      `CREATE TABLE probe (id serial PRIMARY KEY, user_id uuid NOT NULL, note text NOT NULL);
       ALTER TABLE probe ENABLE ROW LEVEL SECURITY;
       CREATE POLICY probe_owner ON probe TO kartei_app
         USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
       GRANT SELECT ON probe TO kartei_app;`,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  const expectNoToken = (res: Reply, cookie: string): void => {
    const token = cookie.split('=').slice(1).join('=').split(';')[0] ?? '';
    expect(token.length).toBeGreaterThan(10);
    expect(res.text).not.toContain(token);
    expect(res.text).not.toContain('session_token');
    expect(h.logs.join('\n')).not.toContain(token);
  };

  it('/me works without a session and reports the server mode', async () => {
    const res = await h.call('GET', '/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      user: null,
      server: {
        registrationMode: 'open',
        mail: false,
        google: false,
        passkeys: true,
        connector: false,
        appLogin: true,
      },
    });
    expect((await h.call('GET', '/gesund')).json['accounts']).toBe(true);
  });

  it('invitation, registration, profile, sessions and sign-out end to end', async () => {
    const email = fresh();
    const created = await h.auth.admin.createInvitation(email, null);
    if (!created.ok || created.value.link === null) throw new Error('no invitation link');
    const token = new URL(created.value.link).hash.replace('#t=', '');

    const check = await h.call('POST', '/api/auth/invitation/check', { body: { token } });
    expect(check.status).toBe(200);
    expect(check.json['email']).toBe(email);

    const weak = await h.call('POST', '/api/auth/register', {
      body: { token, name: 'Mia', password: 'abc' },
    });
    expect([weak.status, weak.json['error']]).toEqual([422, 'weak_password']);

    const reg = await h.call('POST', '/api/auth/register', {
      body: { token, name: 'Mia', password: PASSWORD },
    });
    expect(reg.status).toBe(201);
    expect(reg.json).toMatchObject({ user: { email, name: 'Mia', isAdmin: false } });
    expect(reg.cookie).toContain('kartei.session_token=');
    expect(reg.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expectNoToken(reg, reg.cookie);

    const used = await h.call('POST', '/api/auth/register', {
      body: { token, name: 'Mia', password: PASSWORD },
    });
    expect([used.status, used.json['error']]).toEqual([410, 'invitation_used']);
    const bogus = await h.call('POST', '/api/auth/invitation/check', { body: { token: 'nope' } });
    expect([bogus.status, bogus.json['error']]).toEqual([410, 'invitation_invalid']);

    const me = await h.call('GET', '/api/auth/me', { cookie: reg.cookie });
    expect(me.json['user']).toMatchObject({ email });

    const profile = await h.call('PATCH', '/api/auth/profile', {
      cookie: reg.cookie,
      body: { name: 'Mia Neu' },
    });
    expect(profile.json).toMatchObject({ user: { name: 'Mia Neu' } });

    const second = await h.call('POST', '/api/auth/sign-in', {
      body: { email, password: PASSWORD },
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    });
    expect(second.status).toBe(200);
    expectNoToken(second, second.cookie);

    const list = await h.call('GET', '/api/auth/sessions', { cookie: reg.cookie });
    const sessions = list.json['sessions'] as Array<Record<string, unknown>>;
    expect(sessions).toHaveLength(2);
    expect(sessions.map((s) => s['device'])).toContainEqual({
      browser: 'Safari',
      system: 'iPhone',
    });
    expect(Object.keys(sessions[0] ?? {}).sort()).toEqual(
      ['createdAt', 'current', 'device', 'expiresAt', 'id', 'lastActiveAt'].sort(),
    );
    const other = sessions.find((s) => s['current'] === false);
    expect(other?.['device']).toEqual({ browser: 'Safari', system: 'iPhone' });

    // Only own sessions: a foreign or unknown id is 404, the current one cannot be revoked here.
    expect(
      (await h.call('DELETE', `/api/auth/sessions/${randomUUID()}`, { cookie: reg.cookie })).status,
    ).toBe(404);
    expect(
      (
        await h.call('DELETE', `/api/auth/sessions/${String(other?.['id'])}`, {
          cookie: reg.cookie,
        })
      ).status,
    ).toBe(204);
    expect(
      (await h.call('GET', '/api/auth/me', { cookie: second.cookie })).json['user'],
    ).toBeNull();

    const out = await h.call('POST', '/api/auth/sign-out', { cookie: reg.cookie });
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
    expect((await h.call('GET', '/api/auth/me', { cookie: reg.cookie })).json['user']).toBeNull();
  });

  it('open registration by address, 409 for a taken address', async () => {
    const email = fresh();
    const body = { email, name: 'Open', password: PASSWORD };
    expect((await h.call('POST', '/api/auth/register', { body })).status).toBe(201);
    const again = await h.call('POST', '/api/auth/register', { body });
    expect([again.status, again.json['error']]).toEqual([409, 'email_taken']);
  });

  it('answers 401 without a session on every route that needs one', async () => {
    const id = randomUUID();
    const calls: Array<[string, string, unknown?]> = [
      ['POST', '/api/auth/sign-out'],
      ['GET', '/api/auth/sessions'],
      ['DELETE', `/api/auth/sessions/${id}`],
      ['POST', '/api/auth/sessions/revoke-all', { includeCurrent: false }],
      [
        'POST',
        '/api/auth/password/change',
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      ],
      ['PATCH', '/api/auth/profile', { name: 'X' }],
      ['POST', '/api/auth/delete-account', { password: PASSWORD }],
    ];
    for (const [method, path, body] of calls) {
      const res = await h.call(method, path, body === undefined ? {} : { body });
      expect([path, res.status, res.json['error']]).toEqual([path, 401, 'unauthorized']);
    }
    const probe = await h.call('GET', '/api/probe/mine');
    expect(probe.status).toBe(401);
  });

  it('answers 422 validation for malformed or unexpected bodies', async () => {
    const routes: Array<[string, string]> = [
      ['POST', '/api/auth/sign-in'],
      ['POST', '/api/auth/invitation/check'],
      ['POST', '/api/auth/register'],
      ['POST', '/api/auth/sessions/revoke-all'],
      ['POST', '/api/auth/password/change'],
      ['POST', '/api/auth/password/forgot'],
      ['POST', '/api/auth/password/reset'],
      ['PATCH', '/api/auth/profile'],
    ];
    for (const [method, path] of routes) {
      for (const over of [{ body: {} }, { raw: '{not json' }, { body: { extra: 1 } }]) {
        const res = await h.call(method, path, over);
        expect([path, res.status, res.json['error']]).toEqual([path, 422, 'validation']);
      }
    }
    // The password is optional here (accounts without one confirm with a fresh sign-in).
    for (const over of [{ raw: '{not json' }, { body: { extra: 1 } }]) {
      const res = await h.call('POST', '/api/auth/delete-account', over);
      expect([res.status, res.json['error']]).toEqual([422, 'validation']);
    }
  });

  it('rejects names with control characters before any session check', async () => {
    const res = await h.call('PATCH', '/api/auth/profile', { body: { name: 'a\nb' } });
    expect([res.status, res.json['error']]).toEqual([422, 'validation']);
  });

  it('refuses a foreign Origin, a missing Origin and a wrong content type', async () => {
    const mutating: Array<[string, string]> = [
      ['POST', '/api/auth/sign-in'],
      ['POST', '/api/auth/sign-out'],
      ['POST', '/api/auth/invitation/check'],
      ['POST', '/api/auth/register'],
      ['DELETE', `/api/auth/sessions/${randomUUID()}`],
      ['POST', '/api/auth/sessions/revoke-all'],
      ['POST', '/api/auth/password/change'],
      ['POST', '/api/auth/password/forgot'],
      ['POST', '/api/auth/password/reset'],
      ['PATCH', '/api/auth/profile'],
      ['POST', '/api/auth/delete-account'],
    ];
    for (const [method, path] of mutating) {
      const foreign = await h.call(method, path, { body: {}, origin: 'https://evil.example' });
      expect([path, foreign.status, foreign.json['error']]).toEqual([path, 403, 'csrf']);
      const none = await h.call(method, path, { body: {}, origin: null });
      expect([path, none.status]).toEqual([path, 403]);
      const form = await h.call(method, path, { raw: 'a=b', contentType: 'text/plain' });
      expect([path, form.status]).toEqual([path, 415]);
    }
  });

  it('refuses a body above 16 KB', async () => {
    const res = await h.call('POST', '/api/auth/sign-in', {
      raw: `{"email":"${'a'.repeat(17000)}"}`,
    });
    expect(res.status).toBe(413);
  });

  it('changes the password: wrong current 401, weak 422, others signed out, new one works', async () => {
    const email = fresh();
    const { cookie } = await h.newAccount(email);
    const other = await h.call('POST', '/api/auth/sign-in', {
      body: { email, password: PASSWORD },
    });

    const wrong = await h.call('POST', '/api/auth/password/change', {
      cookie,
      body: { currentPassword: 'not the password', newPassword: NEW_PASSWORD },
    });
    expect([wrong.status, wrong.json['error']]).toEqual([401, 'invalid_credentials']);
    const weak = await h.call('POST', '/api/auth/password/change', {
      cookie,
      body: { currentPassword: PASSWORD, newPassword: 'abc' },
    });
    expect([weak.status, weak.json['error']]).toEqual([422, 'weak_password']);

    const ok = await h.call('POST', '/api/auth/password/change', {
      cookie,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(ok.status).toBe(204);
    expect(ok.text).toBe('');
    expect(ok.cookie).toContain('kartei.session_token=');
    expect((await h.call('GET', '/api/auth/me', { cookie: other.cookie })).json['user']).toBeNull();
    expect((await h.call('GET', '/api/auth/me', { cookie: ok.cookie })).json['user']).toMatchObject(
      { email },
    );
    const signIn = await h.call('POST', '/api/auth/sign-in', {
      body: { email, password: NEW_PASSWORD },
    });
    expect(signIn.status).toBe(200);
  });

  it('forgot answers 202 for known and unknown addresses alike, then rate limits per IP', async () => {
    const email = fresh();
    await h.newAccount(email);
    const known = await h.call('POST', '/api/auth/password/forgot', {
      body: { email },
      peer: '203.0.113.201',
    });
    const unknown = await h.call('POST', '/api/auth/password/forgot', {
      body: { email: 'ghost@example.org' },
      peer: '203.0.113.201',
    });
    expect([known.status, unknown.status]).toEqual([202, 202]);
    expect(known.text).toBe(unknown.text);
    for (let i = 0; i < 3; i++) {
      await h.call('POST', '/api/auth/password/forgot', { body: { email }, peer: '203.0.113.201' });
    }
    const limited = await h.call('POST', '/api/auth/password/forgot', {
      body: { email },
      peer: '203.0.113.201',
    });
    expect([limited.status, limited.json['error']]).toEqual([429, 'rate_limited']);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('lets many app starts behind one IP read /me and /meta, other routes stay at auth_ip', async () => {
    // Shared IPs (school, family, CI smoke run) start the app often; status reads must not run
    // into the 120/min auth_ip rule, but the rest of /api/auth still does (ADR 0012 section 4).
    const peer = '203.0.113.202';
    for (let i = 0; i < 130; i++) {
      const me = await h.call('GET', '/api/auth/me', { peer });
      const meta = await h.call('GET', '/api/auth/meta', { peer });
      expect([me.status, meta.status]).toEqual([200, 200]);
    }
    let last = 0;
    for (let i = 0; i < 121; i++)
      last = (await h.call('GET', '/api/auth/sessions', { peer })).status;
    expect(last).toBe(429);
  });

  it('resets the password with a link token, ends all sessions, rejects a used token', async () => {
    const email = fresh();
    const { cookie } = await h.newAccount(email);
    const link = await h.auth.createResetLink(email);
    const token = new URL(link ?? 'http://x').hash.replace('#t=', '');
    expect(token).not.toBe('');

    const weak = await h.call('POST', '/api/auth/password/reset', {
      body: { token, newPassword: 'abc' },
    });
    expect([weak.status, weak.json['error']]).toEqual([422, 'weak_password']);
    const ok = await h.call('POST', '/api/auth/password/reset', {
      body: { token, newPassword: NEW_PASSWORD },
    });
    expect(ok.status).toBe(204);
    expect((await h.call('GET', '/api/auth/me', { cookie })).json['user']).toBeNull();
    const again = await h.call('POST', '/api/auth/password/reset', {
      body: { token, newPassword: NEW_PASSWORD },
    });
    expect([again.status, again.json['error']]).toEqual([410, 'token_invalid']);
    expect(
      (await h.call('POST', '/api/auth/sign-in', { body: { email, password: NEW_PASSWORD } }))
        .status,
    ).toBe(200);
  });

  it('revoke-all with includeCurrent clears the cookie and ends every session', async () => {
    const email = fresh();
    const { cookie } = await h.newAccount(email);
    const other = await h.call('POST', '/api/auth/sign-in', {
      body: { email, password: PASSWORD },
    });
    const res = await h.call('POST', '/api/auth/sessions/revoke-all', {
      cookie,
      body: { includeCurrent: true },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
    expect((await h.call('GET', '/api/auth/me', { cookie: other.cookie })).json['user']).toBeNull();
  });

  it('deletes the account only with the right password', async () => {
    const email = fresh();
    const { cookie } = await h.newAccount(email);
    const wrong = await h.call('POST', '/api/auth/delete-account', {
      cookie,
      body: { password: 'not the password' },
    });
    expect([wrong.status, wrong.json['error']]).toEqual([401, 'invalid_credentials']);
    const ok = await h.call('POST', '/api/auth/delete-account', {
      cookie,
      body: { password: PASSWORD },
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
    expect(
      (await h.call('POST', '/api/auth/sign-in', { body: { email, password: PASSWORD } })).status,
    ).toBe(401);
  });

  it('answers 429 rate_limited when the password hasher is busy', async () => {
    const email = fresh();
    await h.newAccount(email);
    busy = true;
    try {
      const res = await h.call('POST', '/api/auth/sign-in', {
        body: { email, password: PASSWORD },
      });
      expect([res.status, res.json['error']]).toEqual([429, 'rate_limited']);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      busy = false;
    }
  });

  it('userTx binds app.user_id: each user sees only their own rows; admin routes need an admin', async () => {
    const a = await h.newAccount(fresh());
    const b = await h.newAccount(fresh());
    await h.owner.pool.query(
      `INSERT INTO probe (user_id, note) VALUES ($1, 'a1'), ($1, 'a2'), ($2, 'b1')`,
      [a.id, b.id],
    );
    const mine = async (cookie: string): Promise<string[]> =>
      ((await h.call('GET', '/api/probe/mine', { cookie })).json['rows'] as Array<{ note: string }>)
        .map((r) => r.note)
        .sort();
    expect(await mine(a.cookie)).toEqual(['a1', 'a2']);
    expect(await mine(b.cookie)).toEqual(['b1']);

    expect((await h.call('GET', '/api/probe/admin', { cookie: a.cookie })).status).toBe(403);
    expect((await h.call('GET', '/api/probe/admin')).status).toBe(401);
    // Admin addresses cannot self-register in open mode, so the admin comes in by invitation.
    const inv = await h.auth.admin.createInvitation('admin@example.org', null);
    if (!inv.ok || inv.value.link === null) throw new Error('no invitation');
    const token = new URL(inv.value.link).hash.replace('#t=', '');
    const admin = await h.call('POST', '/api/auth/register', {
      body: { token, name: 'Admin', password: PASSWORD },
    });
    expect(admin.json).toMatchObject({ user: { isAdmin: true } });
    expect((await h.call('GET', '/api/probe/admin', { cookie: admin.cookie })).json).toEqual({
      ok: true,
    });
  });
});
