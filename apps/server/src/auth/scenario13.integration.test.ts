import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, PASSWORD, type Harness } from './harness.testing.js';

// Konzept 12, Szenario 13: brute force protection behind a trusted proxy. IPs from RFC 5737.
const PROXY = '10.0.0.1';
const ALICE = 'alice@example.org';

describe('scenario 13: lockout and rate limits', () => {
  let h: Harness;

  const signIn = (email: string, password: string, over: { peer?: string; xff?: string } = {}) =>
    h.call('POST', '/api/auth/sign-in', {
      body: { email, password },
      peer: over.peer ?? PROXY,
      ...(over.xff === undefined ? {} : { forwardedFor: over.xff }),
    });
  const expireLock = (): Promise<unknown> =>
    h.owner.pool.query("UPDATE auth_lockout SET locked_until = now() - interval '1 second'");

  beforeAll(async () => {
    h = await createHarness({ trustedProxies: [PROXY] });
    await h.newAccount(ALICE);
  });
  afterAll(async () => {
    await h.close();
  });

  it('locks after ten wrong passwords, even for the right one, with a growing Retry-After', async () => {
    for (let i = 1; i <= 10; i++) {
      const res = await signIn(ALICE, 'wrong password', { xff: `203.0.113.${String(i)}` });
      expect(res.status).toBe(401);
      expect(res.json).toEqual({ error: 'invalid_credentials' });
    }
    const locked = await signIn(ALICE, PASSWORD, { xff: '203.0.113.99' });
    expect(locked.status).toBe(429);
    expect(locked.json['error']).toBe('locked');
    const retry = Number(locked.headers.get('retry-after'));
    expect(retry).toBeGreaterThanOrEqual(290);
    expect(retry).toBeLessThanOrEqual(300);
    expect(locked.json['retryAfterSeconds']).toBe(retry);
    expect(locked.headers.getSetCookie()).toEqual([]);

    await expireLock();
    expect((await signIn(ALICE, 'wrong password', { xff: '203.0.113.50' })).status).toBe(401);
    const second = await signIn(ALICE, PASSWORD, { xff: '203.0.113.51' });
    expect(second.status).toBe(429);
    const longer = Number(second.headers.get('retry-after'));
    expect(longer).toBeGreaterThanOrEqual(590);
    expect(longer).toBeLessThanOrEqual(600);
  });

  it('counts the socket address of an untrusted sender, not its forged X-Forwarded-For', async () => {
    for (let i = 1; i <= 20; i++) {
      const res = await signIn(`nobody${String(i)}@example.org`, 'wrong password', {
        peer: '198.51.100.7',
        xff: `203.0.113.${String(100 + i)}`,
      });
      expect(res.status).toBe(401);
    }
    const blocked = await signIn('nobody21@example.org', 'wrong password', {
      peer: '198.51.100.7',
      xff: '203.0.113.200',
    });
    expect(blocked.status).toBe(429);
    expect(blocked.json['error']).toBe('rate_limited');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    const other = await signIn('nobody22@example.org', 'wrong password', { peer: '198.51.100.8' });
    expect(other.status).toBe(401);
  });

  it('resets the lock with a correct sign-in once the lock has expired', async () => {
    await expireLock();
    const ok = await signIn(ALICE, PASSWORD, { xff: '203.0.113.60' });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ user: { email: ALICE } });
    const res = await h.owner.pool.query<{ failures: number; level: number }>(
      'SELECT failures, level FROM auth_lockout WHERE subject = $1',
      [h.auth.limiter.subject(ALICE)],
    );
    const row = res.rows[0];
    expect(row === undefined || (row.failures === 0 && row.level === 0)).toBe(true);
  });

  it('logs neither the address, an IP nor a password', () => {
    const text = h.logs.join('\n');
    expect(text).toContain('auth.password_failed');
    expect(text).toContain('auth.locked');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('example.org');
    expect(text).not.toMatch(/203\.0\.113\.|198\.51\.100\./);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('wrong password');
    expect(text).not.toContain('kartei.session_token');
  });
});
