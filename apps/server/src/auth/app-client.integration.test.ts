import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
});
