import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { safeReturnTo } from '@kartei/auth';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BASE, PASSWORD, createHarness, type Harness, type Reply } from './harness.testing.js';
import { SoftwareAuthenticator } from './webauthn.testing.js';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const BA = '/api/auth/ba';

/** Merges `name=value` cookie strings, later ones win, empty values (deleted cookies) vanish. */
function jar(...parts: string[]): string {
  const map = new Map<string, string>();
  for (const part of parts)
    for (const pair of part.split(';')) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      map.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  return [...map]
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

interface Profile {
  sub: string;
  email: string;
  email_verified: boolean;
}

/** Fake Google: token endpoint and certificate endpoint, answered through `fetch`. */
function fakeGoogle() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, Profile>();
  const real = globalThis.fetch;
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
  const idToken = (p: Profile): string => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
    const body = b64({
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      iat: now,
      exp: now + 3000,
      name: 'Gina Google',
      ...p,
    });
    const sig = createSign('SHA256')
      .update(`${head}.${body}`)
      .sign(privateKey)
      .toString('base64url');
    return `${head}.${body}.${sig}`;
  };
  globalThis.fetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const form = new URLSearchParams(String((init?.body as string | undefined) ?? ''));
      const profile = codes.get(form.get('code') ?? '');
      if (!profile) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({
        access_token: 'google-access-token-secret',
        refresh_token: 'google-refresh-token-secret',
        id_token: idToken(profile),
        expires_in: 3600,
        token_type: 'Bearer',
        scope: 'openid email profile',
      });
    }
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) {
      return Response.json({ keys: [jwk] });
    }
    return real(input, init);
  };
  return {
    restore: () => {
      globalThis.fetch = real;
    },
    issue(profile: Profile): string {
      const code = randomUUID();
      codes.set(code, profile);
      return code;
    },
  };
}

describe('passkeys and Google sign-in (ADR 0020)', () => {
  let h: Harness;
  const google = fakeGoogle();
  let n = 0;
  const fresh = (): string => `gina${String(++n)}@example.org`;
  const issued: string[] = [];

  beforeAll(async () => {
    h = await createHarness({ google: { clientId: CLIENT_ID, clientSecret: 'test-secret' } });
  });
  afterAll(async () => {
    google.restore();
    await h.close();
  });
  afterEach(() => {
    issued.length = 0;
  });

  const invitation = async (email: string): Promise<string> => {
    const r = await h.auth.admin.createInvitation(email, null);
    if (!r.ok || r.value.link === null) throw new Error('no invitation');
    return new URL(r.value.link).hash.replace('#t=', '');
  };

  /** Start a Google flow; returns what the browser would hold when Google redirects back. */
  async function startGoogle(
    body: Record<string, unknown>,
    cookie?: string,
  ): Promise<{ start: Reply; state: string | null; cookie: string }> {
    const start = await h.call('POST', '/api/auth/google/start', {
      body,
      ...(cookie ? { cookie } : {}),
    });
    const url = typeof start.json['url'] === 'string' ? new URL(start.json['url']) : null;
    expect(url?.origin).toBe('https://accounts.google.com');
    return {
      start,
      state: url?.searchParams.get('state') ?? null,
      cookie: jar(cookie ?? '', start.cookie),
    };
  }

  const callback = (
    flow: { state: string | null; cookie: string },
    profile: Profile,
  ): Promise<Reply> =>
    h.call('GET', `${BA}/callback/google?code=${google.issue(profile)}&state=${flow.state ?? ''}`, {
      cookie: flow.cookie,
      origin: null,
    });

  const signedIn = (res: Reply): boolean =>
    res.status === 302 &&
    !(res.headers.get('location') ?? '').includes('error=') &&
    res.cookie.includes('kartei.session_token=');
  const errorOf = (res: Reply): string | null =>
    new URL(res.headers.get('location') ?? '/', BASE).searchParams.get('error');

  const count = async (sqlText: string, params: unknown[] = []): Promise<number> =>
    Number((await h.owner.pool.query<{ count: string }>(sqlText, params)).rows[0]?.count);

  async function googleRegister(email: string, profile?: Partial<Profile>) {
    const token = await invitation(email);
    const flow = await startGoogle({ mode: 'register', invitationToken: token });
    const res = await callback(flow, {
      sub: randomUUID(),
      email,
      email_verified: true,
      ...profile,
    });
    return { token, res, flow };
  }

  const ageSession = (): Promise<unknown> =>
    h.owner.pool.query(`UPDATE auth_session SET created_at = now() - interval '1 hour'`);

  async function addPasskey(cookie: string, device: SoftwareAuthenticator): Promise<Reply> {
    const opts = await h.call('GET', `${BA}/passkey/generate-register-options`, { cookie });
    expect(opts.status).toBe(200);
    return h.call('POST', `${BA}/passkey/verify-registration`, {
      cookie: jar(cookie, opts.cookie),
      body: { response: device.register(opts.json as { challenge: string; user: { id: string } }) },
    });
  }

  it('meta reports Google and passkeys', async () => {
    const res = await h.call('GET', '/api/auth/meta');
    expect(res.json).toMatchObject({ google: true, passkeys: true });
  });

  it('goes back to the sign-in of the packaged app when Google refuses', async () => {
    const page = `/app-anmeldung?c=${'a'.repeat(43)}&neu=1`;
    const refusedAt = async (returnTo: string): Promise<URL> => {
      const flow = await startGoogle({ mode: 'signIn', returnTo });
      const res = await h.call(
        'GET',
        `${BA}/callback/google?error=access_denied&state=${flow.state ?? ''}`,
        { cookie: flow.cookie, origin: null },
      );
      expect(res.status).toBe(302);
      return new URL(res.headers.get('location') ?? '/', BASE);
    };
    const back = await refusedAt(page);
    expect(back.origin).toBe(new URL(BASE).origin);
    expect(back.pathname + back.search).toBe(`${page}&error=access_denied`);
    expect((await refusedAt('/verbinden')).pathname).toBe('/konto');
  });

  it('only listed Better Auth paths are reachable', async () => {
    for (const [method, path] of [
      ['POST', '/sign-in/email'],
      ['GET', '/list-sessions'],
      ['POST', '/sign-out'],
      ['GET', '/get-session'],
      ['POST', '/passkey/delete-passkey'],
      ['GET', '/passkey/list-user-passkeys'],
      ['POST', '/link-social'],
    ] as const) {
      const res = await h.call(method, `${BA}${path}`, method === 'POST' ? { body: {} } : {});
      expect([method, path, res.status]).toEqual([method, path, 404]);
    }
  });

  it('registers a passkey and signs in with it, without an address', async () => {
    const acc = await h.newAccount(fresh());
    const device = new SoftwareAuthenticator('localhost', BASE);
    const added = await addPasskey(acc.cookie, device);
    expect(added.status).toBe(200);

    const methods = await h.call('GET', '/api/auth/methods', { cookie: acc.cookie });
    expect(methods.json).toMatchObject({ password: true, google: { linked: false } });
    expect(methods.json['passkeys']).toHaveLength(1);

    const opts = await h.call('GET', `${BA}/passkey/generate-authenticate-options`);
    expect(opts.status).toBe(200);
    const verified = await h.call('POST', `${BA}/passkey/verify-authentication`, {
      cookie: opts.cookie,
      body: { response: device.authenticate(opts.json as { challenge: string }) },
    });
    expect(verified.status).toBe(200);
    expect(verified.cookie).toContain('kartei.session_token=');
    const me = await h.call('GET', '/api/auth/me', { cookie: verified.cookie });
    expect(me.json['user']).toMatchObject({ id: acc.id });

    // A signature from another device is refused.
    const other = new SoftwareAuthenticator('localhost', BASE);
    const opts2 = await h.call('GET', `${BA}/passkey/generate-authenticate-options`);
    const forged = await h.call('POST', `${BA}/passkey/verify-authentication`, {
      cookie: opts2.cookie,
      body: { response: other.authenticate(opts2.json as { challenge: string }) },
    });
    expect(forged.status).toBeGreaterThanOrEqual(400);
    expect(forged.cookie).not.toContain('session_token');
  });

  it('renames a passkey and keeps the list in /methods', async () => {
    const acc = await h.newAccount(fresh());
    await addPasskey(acc.cookie, new SoftwareAuthenticator('localhost', BASE));
    const list = (await h.call('GET', '/api/auth/methods', { cookie: acc.cookie })).json[
      'passkeys'
    ] as Array<{ id: string }>;
    const id = list[0]?.id ?? '';
    const ok = await h.call('POST', '/api/auth/passkeys/rename', {
      cookie: acc.cookie,
      body: { id, name: 'Laptop' },
    });
    expect(ok.status).toBe(204);
    const after = (await h.call('GET', '/api/auth/methods', { cookie: acc.cookie })).json[
      'passkeys'
    ] as Array<{ name: string }>;
    expect(after[0]?.name).toBe('Laptop');
    const bad = await h.call('POST', '/api/auth/passkeys/rename', {
      cookie: acc.cookie,
      body: { id, name: '' },
    });
    expect(bad.status).toBe(422);
  });

  it('registers with Google through a valid invitation for the same address', async () => {
    const email = fresh();
    const { token, res } = await googleRegister(email);
    expect(signedIn(res)).toBe(true);
    expect(res.headers.getSetCookie().join('\n')).toMatch(/ka_oauth=;.*Max-Age=0/);
    const users = await h.owner.pool.query<{ id: string; email_verified: boolean }>(
      'SELECT id, email_verified FROM auth_user WHERE email = $1',
      [email],
    );
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]?.email_verified).toBe(true);
    const inv = await h.owner.pool.query<{ used_at: Date | null; used_by: string }>(
      'SELECT used_at, used_by FROM auth_invitation WHERE email = $1',
      [email],
    );
    expect(inv.rows[0]?.used_at).not.toBeNull();
    expect(inv.rows[0]?.used_by).toBe(users.rows[0]?.id);
    // The invitation cannot be used again.
    const again = await h.call('POST', '/api/auth/invitation/check', { body: { token } });
    expect(again.status).toBe(410);
    const me = await h.call('GET', '/api/auth/me', { cookie: res.cookie });
    expect(me.json['user']).toMatchObject({ email });
  });

  it('stores no Google tokens', async () => {
    const email = fresh();
    const { res } = await googleRegister(email);
    expect(signedIn(res)).toBe(true);
    const rows = await h.owner.pool.query<Record<string, unknown>>(
      `SELECT a.* FROM auth_account a JOIN auth_user u ON u.id = a.user_id
       WHERE u.email = $1 AND a.provider_id = 'google'`,
      [email],
    );
    expect(rows.rows).toHaveLength(1);
    const row = rows.rows[0];
    for (const k of [
      'access_token',
      'refresh_token',
      'id_token',
      'access_token_expires_at',
      'refresh_token_expires_at',
    ])
      expect([k, row?.[k]]).toEqual([k, null]);
    expect(JSON.stringify(row)).not.toContain('google-access-token-secret');
    expect(h.logs.join('\n')).not.toContain('google-access-token-secret');
  });

  it('refuses another address, a missing invitation and an unconfirmed address', async () => {
    const email = fresh();
    const token = await invitation(email);
    const other = await startGoogle({ mode: 'register', invitationToken: token });
    const wrong = await callback(other, {
      sub: randomUUID(),
      email: fresh(),
      email_verified: true,
    });
    expect(signedIn(wrong)).toBe(false);
    expect(errorOf(wrong)).toBe('invitation_email_mismatch');

    const unconfirmed = await startGoogle({ mode: 'register', invitationToken: token });
    const unc = await callback(unconfirmed, { sub: randomUUID(), email, email_verified: false });
    expect(signedIn(unc)).toBe(false);
    expect(errorOf(unc)).toBe('email_not_verified');

    // Sign in with Google without account and without invitation creates nothing.
    const none = fresh();
    const flow = await startGoogle({ mode: 'signIn' });
    const res = await callback(flow, { sub: randomUUID(), email: none, email_verified: true });
    expect(signedIn(res)).toBe(false);
    expect(errorOf(res)).toBe('invitation_required');
    expect(await count('SELECT count(*) FROM auth_user WHERE email = $1', [none])).toBe(0);

    // The refused attempts did not consume the invitation: the right address still works.
    const good = await startGoogle({ mode: 'register', invitationToken: token });
    const ok = await callback(good, { sub: randomUUID(), email, email_verified: true });
    expect(signedIn(ok)).toBe(true);

    // Registration with a used or bogus invitation does not even start.
    const used = await h.call('POST', '/api/auth/google/start', {
      body: { mode: 'register', invitationToken: token },
    });
    expect(used.status).toBe(410);
    const bogus = await h.call('POST', '/api/auth/google/start', {
      body: { mode: 'register', invitationToken: 'nope' },
    });
    expect(bogus.status).toBe(410);
  });

  it('rejects a flow cookie with a bad signature', async () => {
    const email = fresh();
    const token = await invitation(email);
    const flow = await startGoogle({ mode: 'register', invitationToken: token });
    const forged = flow.cookie.replace(/ka_oauth=([^.;]+)\.[^;]+/, 'ka_oauth=$1.AAAA');
    const res = await callback(
      { state: flow.state, cookie: forged },
      {
        sub: randomUUID(),
        email,
        email_verified: true,
      },
    );
    expect(signedIn(res)).toBe(false);
    expect(await count('SELECT count(*) FROM auth_user WHERE email = $1', [email])).toBe(0);
  });

  it('lets only one of two simultaneous callbacks use an invitation', async () => {
    const email = fresh();
    const token = await invitation(email);
    const a = await startGoogle({ mode: 'register', invitationToken: token });
    const b = await startGoogle({ mode: 'register', invitationToken: token });
    const profile = { email, email_verified: true };
    const [ra, rb] = await Promise.all([
      callback(a, { sub: randomUUID(), ...profile }),
      callback(b, { sub: randomUUID(), ...profile }),
    ]);
    expect([signedIn(ra), signedIn(rb)].filter(Boolean)).toHaveLength(1);
    expect(await count('SELECT count(*) FROM auth_user WHERE email = $1', [email])).toBe(1);
    expect(
      await count('SELECT count(*) FROM auth_invitation WHERE email = $1 AND used_at IS NOT NULL', [
        email,
      ]),
    ).toBe(1);
  });

  it('links automatically only when the account address is confirmed', async () => {
    const email = fresh();
    const acc = await h.newAccount(email);
    await h.owner.pool.query('UPDATE auth_user SET email_verified = false WHERE id = $1', [acc.id]);
    const sub = randomUUID();
    const flow = await startGoogle({ mode: 'signIn' });
    const refused = await callback(flow, { sub, email, email_verified: true });
    expect(signedIn(refused)).toBe(false);
    expect(
      await count(
        `SELECT count(*) FROM auth_account WHERE user_id = $1 AND provider_id = 'google'`,
        [acc.id],
      ),
    ).toBe(0);

    await h.owner.pool.query('UPDATE auth_user SET email_verified = true WHERE id = $1', [acc.id]);
    const unverifiedAtGoogle = await startGoogle({ mode: 'signIn' });
    const r2 = await callback(unverifiedAtGoogle, { sub, email, email_verified: false });
    expect(signedIn(r2)).toBe(false);

    const flow3 = await startGoogle({ mode: 'signIn' });
    const linked = await callback(flow3, { sub, email, email_verified: true });
    expect(signedIn(linked)).toBe(true);
    const me = await h.call('GET', '/api/auth/me', { cookie: linked.cookie });
    expect(me.json['user']).toMatchObject({ id: acc.id });
    expect(
      await count(
        `SELECT count(*) FROM auth_account WHERE user_id = $1 AND provider_id = 'google'`,
        [acc.id],
      ),
    ).toBe(1);
    expect(await count('SELECT count(*) FROM auth_user WHERE email = $1', [email])).toBe(1);
  });

  it('links from settings only with the same address and a fresh session', async () => {
    const email = fresh();
    const acc = await h.newAccount(email);
    await h.owner.pool.query('UPDATE auth_user SET email_verified = true WHERE id = $1', [acc.id]);

    const anonymous = await h.call('POST', '/api/auth/google/start', { body: { mode: 'link' } });
    expect(anonymous.status).toBe(401);

    const flow = await startGoogle({ mode: 'link' }, acc.cookie);
    const different = await callback(flow, {
      sub: randomUUID(),
      email: fresh(),
      email_verified: true,
    });
    expect(errorOf(different)).not.toBeNull();
    expect(
      await count(
        `SELECT count(*) FROM auth_account WHERE user_id = $1 AND provider_id = 'google'`,
        [acc.id],
      ),
    ).toBe(0);

    const flow2 = await startGoogle({ mode: 'link' }, acc.cookie);
    const ok = await callback(flow2, { sub: randomUUID(), email, email_verified: true });
    expect(errorOf(ok)).toBeNull();
    const methods = await h.call('GET', '/api/auth/methods', { cookie: acc.cookie });
    expect(methods.json['google']).toMatchObject({ linked: true });

    await ageSession();
    const stale = await h.call('POST', '/api/auth/google/start', {
      body: { mode: 'link' },
      cookie: acc.cookie,
    });
    expect([stale.status, stale.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);
  });

  it('never removes the last sign-in method and asks for a fresh sign-in', async () => {
    const email = fresh();
    const { res } = await googleRegister(email);
    expect(signedIn(res)).toBe(true);
    const cookie = res.cookie;
    const device = new SoftwareAuthenticator('localhost', BASE);

    // Google only: unlinking is the last method.
    const last = await h.call('POST', '/api/auth/google/unlink', { cookie });
    expect([last.status, last.json['error']]).toEqual([409, 'LAST_METHOD']);

    expect((await addPasskey(cookie, device)).status).toBe(200);
    const id =
      (
        (await h.call('GET', '/api/auth/methods', { cookie })).json['passkeys'] as Array<{
          id: string;
        }>
      )[0]?.id ?? '';

    // With the passkey in place, Google can go; then the passkey is the last method.
    expect((await h.call('POST', '/api/auth/google/unlink', { cookie })).status).toBe(204);
    const lastPasskey = await h.call('POST', '/api/auth/passkeys/delete', { cookie, body: { id } });
    expect([lastPasskey.status, lastPasskey.json['error']]).toEqual([409, 'LAST_METHOD']);

    // A password can be set (fresh session), then the passkey may go.
    await ageSession();
    const stale = await h.call('POST', '/api/auth/password/set', {
      cookie,
      body: { newPassword: PASSWORD },
    });
    expect([stale.status, stale.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);
    const staleOpts = await h.call('GET', `${BA}/passkey/generate-register-options`, { cookie });
    expect([staleOpts.status, staleOpts.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);
    const staleDelete = await h.call('POST', '/api/auth/passkeys/delete', { cookie, body: { id } });
    expect(staleDelete.status).toBe(403);
  });

  it('re-confirmation with the password makes a stale session fresh again', async () => {
    const acc = await h.newAccount(fresh());
    const device = new SoftwareAuthenticator('localhost', BASE);
    expect((await addPasskey(acc.cookie, device)).status).toBe(200);
    await ageSession();
    const id =
      (
        (await h.call('GET', '/api/auth/methods', { cookie: acc.cookie })).json[
          'passkeys'
        ] as Array<{ id: string }>
      )[0]?.id ?? '';
    const stale = await h.call('POST', '/api/auth/passkeys/delete', {
      cookie: acc.cookie,
      body: { id },
    });
    expect([stale.status, stale.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);

    const wrong = await h.call('POST', '/api/auth/reauth', {
      cookie: acc.cookie,
      body: { password: 'wrong password here' },
    });
    expect(wrong.status).toBe(401);
    const re = await h.call('POST', '/api/auth/reauth', {
      cookie: acc.cookie,
      body: { password: PASSWORD },
    });
    expect(re.status).toBe(200);
    const deleted = await h.call('POST', '/api/auth/passkeys/delete', {
      cookie: re.cookie,
      body: { id },
    });
    expect(deleted.status).toBe(204);
    expect(await count('SELECT count(*) FROM auth_passkey WHERE user_id = $1', [acc.id])).toBe(0);
  });

  it('deleting the account removes passkeys and the Google link', async () => {
    const email = fresh();
    const acc = await h.newAccount(email);
    await h.owner.pool.query('UPDATE auth_user SET email_verified = true WHERE id = $1', [acc.id]);
    expect(
      (await addPasskey(acc.cookie, new SoftwareAuthenticator('localhost', BASE))).status,
    ).toBe(200);
    const flow = await startGoogle({ mode: 'link' }, acc.cookie);
    expect(
      errorOf(await callback(flow, { sub: randomUUID(), email, email_verified: true })),
    ).toBeNull();
    expect(await count('SELECT count(*) FROM auth_passkey WHERE user_id = $1', [acc.id])).toBe(1);

    const del = await h.call('POST', '/api/auth/delete-account', {
      cookie: acc.cookie,
      body: { password: PASSWORD },
    });
    expect(del.status).toBe(204);
    expect(await count('SELECT count(*) FROM auth_passkey WHERE user_id = $1', [acc.id])).toBe(0);
    expect(await count('SELECT count(*) FROM auth_account WHERE user_id = $1', [acc.id])).toBe(0);
  });

  it('clears a leftover flow cookie when Google sign-in starts', async () => {
    const stale = await startGoogle({
      mode: 'register',
      invitationToken: await invitation(fresh()),
    });
    expect(stale.cookie).toContain('ka_oauth=');
    const again = await h.call('POST', '/api/auth/google/start', {
      body: { mode: 'signIn' },
      cookie: stale.cookie,
    });
    expect(again.status).toBe(200);
    const lines = again.headers.getSetCookie().filter((l) => l.startsWith('ka_oauth='));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^ka_oauth=;.*Max-Age=0/);
  });

  it('accepts only in-app paths as return target', () => {
    for (const bad of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      'https:',
      'javascript:alert(1)',
      '/ok\tpath',
      '/ok\npath',
      '/ok\u0000',
      'evil',
      '/' + 'a'.repeat(250),
    ]) {
      expect([bad, safeReturnTo(bad)]).toEqual([bad, '/decks']);
    }
    expect(safeReturnTo('/konto?tab=anmeldung')).toBe('/konto?tab=anmeldung');
    expect(safeReturnTo(undefined)).toBe('/decks');
  });

  it('refuses a link callback when another session is signed in', async () => {
    const email = fresh();
    const a = await h.newAccount(email);
    await h.owner.pool.query('UPDATE auth_user SET email_verified = true WHERE id = $1', [a.id]);
    const b = await h.newAccount(fresh());
    const flow = await startGoogle({ mode: 'link' }, a.cookie);
    const res = await callback(
      { state: flow.state, cookie: jar(flow.cookie, b.cookie) },
      { sub: randomUUID(), email, email_verified: true },
    );
    expect(errorOf(res)).toBe('link_session_changed');
    expect(
      await count(
        `SELECT count(*) FROM auth_account WHERE provider_id = 'google' AND user_id = $1`,
        [a.id],
      ),
    ).toBe(0);
  });

  it('treats an expired flow cookie as missing', async () => {
    const email = fresh();
    const token = await invitation(email);
    const flow = await startGoogle({ mode: 'register', invitationToken: token });
    h.clock.offsetMs = 11 * 60 * 1000;
    try {
      const res = await callback(flow, { sub: randomUUID(), email, email_verified: true });
      expect(signedIn(res)).toBe(false);
    } finally {
      h.clock.offsetMs = 0;
    }
    expect(await count('SELECT count(*) FROM auth_user WHERE email = $1', [email])).toBe(0);
  });

  it('answers path variants of Better Auth routes with 404', async () => {
    const acc = await h.newAccount(fresh());
    for (const [method, path] of [
      ['GET', '/passkey%2Fgenerate-register-options'],
      ['GET', '/passkey/generate-register-options/'],
      ['GET', '//passkey/generate-register-options'],
      ['GET', '/Passkey/generate-register-options'],
      ['HEAD', '/passkey/generate-register-options'],
      ['POST', '/passkey/generate-register-options'],
    ] as const) {
      const res = await h.call(method, `${BA}${path}`, { cookie: acc.cookie });
      expect([method, path, res.status]).toEqual([method, path, 404]);
    }
  });

  it('needs a session to create passkey registration options', async () => {
    const res = await h.call('GET', `${BA}/passkey/generate-register-options`);
    expect(res.status).toBe(401);
  });

  it('limits Google start per address', async () => {
    const peer = '203.0.113.77';
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push(
        (await h.call('POST', '/api/auth/google/start', { body: { mode: 'signIn' }, peer })).status,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[11]).toBe(429);
  });

  it('deletes a password-less account only with a fresh session', async () => {
    const { res } = await googleRegister(fresh());
    expect(signedIn(res)).toBe(true);
    await ageSession();
    const stale = await h.call('POST', '/api/auth/delete-account', {
      cookie: res.cookie,
      body: {},
    });
    expect([stale.status, stale.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);

    const { res: res2 } = await googleRegister(fresh());
    const done = await h.call('POST', '/api/auth/delete-account', {
      cookie: res2.cookie,
      body: {},
    });
    expect(done.status).toBe(204);
  });

  it('asks for the password when the account has one', async () => {
    const acc = await h.newAccount(fresh());
    const res = await h.call('POST', '/api/auth/delete-account', { cookie: acc.cookie, body: {} });
    expect([res.status, res.json['error']]).toEqual([422, 'validation']);
    expect(await count('SELECT count(*) FROM auth_user WHERE id = $1', [acc.id])).toBe(1);
  });

  it('keeps one method when two last passkeys are deleted at the same time', async () => {
    const { res } = await googleRegister(fresh());
    const cookie = res.cookie;
    expect((await addPasskey(cookie, new SoftwareAuthenticator('localhost', BASE))).status).toBe(
      200,
    );
    expect((await addPasskey(cookie, new SoftwareAuthenticator('localhost', BASE))).status).toBe(
      200,
    );
    expect((await h.call('POST', '/api/auth/google/unlink', { cookie })).status).toBe(204);
    const ids = (
      (await h.call('GET', '/api/auth/methods', { cookie })).json['passkeys'] as Array<{
        id: string;
      }>
    ).map((p) => p.id);
    expect(ids).toHaveLength(2);

    const results = await Promise.all(
      ids.map((id) => h.call('POST', '/api/auth/passkeys/delete', { cookie, body: { id } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect(await count('SELECT count(*) FROM auth_passkey')).toBeGreaterThanOrEqual(1);
    const left = (await h.call('GET', '/api/auth/methods', { cookie })).json[
      'passkeys'
    ] as unknown[];
    expect(left).toHaveLength(1);
  });

  it('frees the invitation again when the account row cannot be created', async () => {
    const email = fresh();
    const token = await invitation(email);
    const sub = `boom-${randomUUID()}`;
    await h.owner.pool.query(`
      CREATE OR REPLACE FUNCTION test_block_account() RETURNS trigger AS $$
      BEGIN
        IF NEW.account_id LIKE 'boom-%' THEN RAISE EXCEPTION 'blocked'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await h.owner.pool.query(
      `CREATE TRIGGER test_block_account BEFORE INSERT ON auth_account
       FOR EACH ROW EXECUTE FUNCTION test_block_account()`,
    );
    try {
      const flow = await startGoogle({ mode: 'register', invitationToken: token });
      const res = await callback(flow, { sub, email, email_verified: true });
      expect(signedIn(res)).toBe(false);
    } finally {
      await h.owner.pool.query('DROP TRIGGER test_block_account ON auth_account');
    }
    const [inv] = (
      await h.owner.pool.query<{ used_at: Date | null; used_by: string | null }>(
        'SELECT used_at, used_by FROM auth_invitation WHERE email = $1',
        [email],
      )
    ).rows;
    expect(inv?.used_by ?? null).toBeNull();
    expect(inv?.used_at ?? null).toBeNull();
    // The right address still registers with the same invitation.
    const flow2 = await startGoogle({ mode: 'register', invitationToken: token });
    expect(
      signedIn(await callback(flow2, { sub: randomUUID(), email, email_verified: true })),
    ).toBe(true);
  });
});

describe('passkey notice mails (ADR 0020)', () => {
  let h: Harness;
  const sent: Array<{ to: string; subject: string }> = [];

  beforeAll(async () => {
    h = await createHarness({
      mail: {
        enabled: true,
        send: (m) => {
          sent.push({ to: m.to, subject: m.subject });
          return Promise.resolve();
        },
      },
    });
  });
  afterAll(async () => {
    await h.close();
  });

  it('tells the owner about an added and a removed passkey', async () => {
    const email = 'notice@example.org';
    const acc = await h.newAccount(email);
    const opts = await h.call('GET', `${BA}/passkey/generate-register-options`, {
      cookie: acc.cookie,
    });
    const device = new SoftwareAuthenticator('localhost', BASE);
    const added = await h.call('POST', `${BA}/passkey/verify-registration`, {
      cookie: jar(acc.cookie, opts.cookie),
      body: { response: device.register(opts.json as { challenge: string; user: { id: string } }) },
    });
    expect(added.status).toBe(200);
    expect(sent).toContainEqual({ to: email, subject: 'Passkey hinzugefügt' });

    const id =
      (
        (await h.call('GET', '/api/auth/methods', { cookie: acc.cookie })).json[
          'passkeys'
        ] as Array<{ id: string }>
      )[0]?.id ?? '';
    expect(
      (await h.call('POST', '/api/auth/passkeys/delete', { cookie: acc.cookie, body: { id } }))
        .status,
    ).toBe(204);
    await vi.waitFor(() => expect(sent).toContainEqual({ to: email, subject: 'Passkey entfernt' }));
  });
});
