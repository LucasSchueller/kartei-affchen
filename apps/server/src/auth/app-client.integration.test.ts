import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHarness, PASSWORD, type Harness } from './harness.testing.js';

const APP = 'https://localhost';

describe('account sessions of the packaged app (ADR 0028)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const call = async (method: string, path: string, token: string | null, body?: unknown) => {
    const res = await h.app.request(path, {
      method,
      headers: {
        origin: APP,
        'user-agent': 'Mozilla/5.0 (Linux; Android 16) Chrome/143.0',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(res.headers.getSetCookie()).toEqual([]);
    const text = await res.text();
    return {
      status: res.status,
      session: res.headers.get('x-kartei-session'),
      json: (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>,
    };
  };

  it('signs in, uses, lists and ends a session without any cookie', async () => {
    const email = 'app@example.org';
    await h.newAccount(email);
    const signIn = await call('POST', '/api/auth/sign-in', null, { email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    const token = signIn.session;
    if (token === null) throw new Error('no session token');

    expect((await call('GET', '/api/auth/me', token)).json['user']).toMatchObject({ email });
    const { sessions } = (await call('GET', '/api/auth/sessions', token)).json as {
      sessions: { current: boolean; device: { system: string } }[];
    };
    expect(sessions.find((s) => s.current)?.device.system).toBe('Android');

    const out = await call('POST', '/api/auth/sign-out', token);
    expect([out.status, out.session]).toEqual([204, 'none']);
    expect((await call('GET', '/api/auth/me', token)).json['user']).toBeNull();
    expect(h.logs.join('\n')).not.toContain(token);
  });

  it('hands out the new token when a password change replaces the session', async () => {
    const email = 'change@example.org';
    await h.newAccount(email);
    const first = (await call('POST', '/api/auth/sign-in', null, { email, password: PASSWORD }))
      .session;
    const changed = await call('POST', '/api/auth/password/change', first, {
      currentPassword: PASSWORD,
      newPassword: 'another long passphrase',
    });
    expect(changed.status).toBe(204);
    expect(changed.session).not.toBe(first);
    expect((await call('GET', '/api/auth/me', changed.session)).json['user']).not.toBeNull();
    expect((await call('GET', '/api/auth/me', first)).json['user']).toBeNull();
  });

  describe('sign-in through the browser (ADR 0033)', () => {
    const pkce = () => {
      const verifier = randomBytes(32).toString('base64url');
      return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
    };
    const codeFor = async (cookie: string, challenge: string): Promise<string> => {
      const res = await h.call('POST', '/api/auth/app/code', { cookie, body: { challenge } });
      expect(res.status).toBe(200);
      return String(res.json['code']);
    };
    const redeem = (code: string, verifier: string, token: string | null = null) =>
      call('POST', '/api/auth/app/session', token, { code, verifier });

    it('gives the app its own session for the account of the browser, once', async () => {
      const email = 'browser@example.org';
      const { cookie } = await h.newAccount(email);
      const { verifier, challenge } = pkce();
      const code = await codeFor(cookie, challenge);

      const res = await redeem(code, verifier);
      expect(res.status).toBe(200);
      expect(res.json['user']).toMatchObject({ email });
      expect((await call('GET', '/api/auth/me', res.session)).json['user']).toMatchObject({
        email,
      });
      const { sessions } = (await call('GET', '/api/auth/sessions', res.session)).json as {
        sessions: { current: boolean; device: { system: string } }[];
      };
      expect(sessions).toHaveLength(2);
      expect(sessions.find((s) => s.current)?.device.system).toBe('Android');

      expect((await redeem(code, verifier)).status).toBe(410);
      // The browser stays signed in when the app signs out.
      await call('POST', '/api/auth/sign-out', res.session);
      expect((await h.call('GET', '/api/auth/me', { cookie })).json['user']).not.toBeNull();
      const all = h.logs.join('\n');
      for (const secret of [code, verifier, String(res.session)]) expect(all).not.toContain(secret);
    });

    it('refuses a wrong verifier, an expired code and the code of an ended session', async () => {
      const { cookie } = await h.newAccount('refuse@example.org');
      const { verifier, challenge } = pkce();

      const stolen = await codeFor(cookie, challenge);
      expect((await redeem(stolen, pkce().verifier)).status).toBe(410);
      expect((await redeem(stolen, verifier)).status).toBe(410);

      const late = await codeFor(cookie, challenge);
      h.clock.offsetMs = 61_000;
      try {
        expect((await redeem(late, verifier)).status).toBe(410);
      } finally {
        h.clock.offsetMs = 0;
      }

      const orphan = await codeFor(cookie, challenge);
      await h.call('POST', '/api/auth/sign-out', { cookie });
      expect((await redeem(orphan, verifier)).status).toBe(410);
    });

    it('gives each side only its own half', async () => {
      const { cookie } = await h.newAccount('halves@example.org');
      const { verifier, challenge } = pkce();
      const code = await codeFor(cookie, challenge);
      const fromBrowser = await h.call('POST', '/api/auth/app/session', {
        cookie,
        body: { code, verifier },
      });
      expect(fromBrowser.status).toBe(404);
      const { session } = await redeem(code, verifier);
      expect((await call('POST', '/api/auth/app/code', session, { challenge })).status).toBe(404);
      expect((await h.call('POST', '/api/auth/app/code', { body: { challenge } })).status).toBe(
        401,
      );
      const bad = await h.call('POST', '/api/auth/app/code', { cookie, body: { challenge: 'x' } });
      expect(bad.status).toBe(422);
      const foreign = await h.call('POST', '/api/auth/app/code', {
        cookie,
        origin: 'https://evil.example',
        body: { challenge },
      });
      expect(foreign.status).toBe(403);
    });

    it('confirms a sensitive change only with a fresh browser session of the same account', async () => {
      const { id, cookie } = await h.newAccount('fresh@example.org');
      const age = () =>
        h.owner.pool.query(
          "UPDATE auth_session SET created_at = now() - interval '1 hour' WHERE user_id = $1",
          [id],
        );
      const first = pkce();
      await age();
      // Not fresh in the browser: the app's session is not fresh either.
      const { session } = await redeem(await codeFor(cookie, first.challenge), first.verifier);
      const setPassword = (token: string | null) =>
        call('POST', '/api/auth/password/set', token, { newPassword: 'another long passphrase' });
      expect((await setPassword(session)).json['error']).toBe('REAUTH_REQUIRED');
      const stale = await h.call('POST', '/api/auth/app/code', {
        cookie,
        body: { challenge: first.challenge, fresh: true },
      });
      expect([stale.status, stale.json['error']]).toEqual([403, 'REAUTH_REQUIRED']);

      const again = await h.call('POST', '/api/auth/sign-in', {
        body: { email: 'fresh@example.org', password: PASSWORD },
      });
      const second = pkce();
      const renewed = await redeem(
        await codeFor(again.cookie, second.challenge),
        second.verifier,
        session,
      );
      expect((await setPassword(renewed.session)).json['error']).toBe('password_set');
      // The old session of the app is replaced, not kept next to the new one.
      expect((await call('GET', '/api/auth/me', session)).json['user']).toBeNull();

      const other = await h.newAccount('other@example.org');
      const third = pkce();
      const mixed = await redeem(
        await codeFor(other.cookie, third.challenge),
        third.verifier,
        renewed.session,
      );
      expect([mixed.status, mixed.json['error']]).toEqual([409, 'account_mismatch']);

      // Same without a session of the app: it ended while the browser was in front.
      const fourth = pkce();
      const swapped = await call('POST', '/api/auth/app/session', null, {
        code: await codeFor(other.cookie, fourth.challenge),
        verifier: fourth.verifier,
        account: id,
      });
      expect([swapped.status, swapped.json['error']]).toEqual([409, 'account_mismatch']);
      expect(swapped.session).toBeNull();
    });

    it('leaves no session behind when everything is signed out while the code is redeemed', async () => {
      const { id, cookie } = await h.newAccount('race@example.org');
      const { verifier, challenge } = pkce();
      const code = await codeFor(cookie, challenge);
      const signOut = await h.owner.pool.connect();
      try {
        await signOut.query('BEGIN');
        await signOut.query('DELETE FROM auth_session WHERE user_id = $1', [id]);
        const pending = redeem(code, verifier);
        // The app's session is there and the request waits for the sign-out.
        await vi.waitFor(async () => {
          const { rows } = await h.owner.pool.query(
            "SELECT 1 FROM auth_session WHERE user_id = $1 AND user_agent LIKE '%Android%'",
            [id],
          );
          expect(rows).toHaveLength(1);
        });
        await signOut.query('COMMIT');
        expect((await pending).status).toBe(410);
      } finally {
        await signOut.query('ROLLBACK'); // no effect after the commit, frees the rows otherwise
        signOut.release();
      }
      const { rows } = await h.owner.pool.query('SELECT 1 FROM auth_session WHERE user_id = $1', [
        id,
      ]);
      expect(rows).toHaveLength(0);
    });
  });
});
