import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@kartei/db';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import { createAuthLimiter, type AuthLimiter } from './store.js';
import { RULES } from './rules.js';

describe('auth limiter on Postgres', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  let admin: ReturnType<typeof createDb>;
  let clock = new Date();
  let limiter: AuthLimiter;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    runtime = createDb(testDb.appUrl);
    admin = createDb(testDb.migrationUrl);
    limiter = createAuthLimiter({ db: runtime.db, secret: 'test-secret', now: () => clock });
  });

  afterAll(async () => {
    await runtime?.pool.end();
    await admin?.pool.end();
    await testDb?.drop();
  });

  it('counts within the window, blocks above the limit and reports the wait time', async () => {
    const rule = RULES.forgotAccount; // 3 per hour
    for (let i = 0; i < 3; i++)
      expect(await limiter.hit(rule, 'a@example.org')).toEqual({ allowed: true });
    const blocked = await limiter.hit(rule, 'a@example.org');
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBeGreaterThan(3590);
      expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(3600);
    }
  });

  it('counts address keys case- and whitespace-insensitively', async () => {
    const rule = RULES.forgotAccount; // 3 per hour
    await limiter.hit(rule, 'A@x.org');
    await limiter.hit(rule, ' a@x.org');
    await limiter.hit(rule, 'a@X.ORG ');
    expect((await limiter.hit(rule, 'a@x.org')).allowed).toBe(false);
  });

  it('starts a new window after expiry', async () => {
    const rule = RULES.forgotIp; // 5 per hour
    for (let i = 0; i < 6; i++) await limiter.hit(rule, '203.0.113.7');
    expect((await limiter.hit(rule, '203.0.113.7')).allowed).toBe(false);
    await admin.pool.query(
      `UPDATE auth_rate_limit SET window_start = now() - interval '2 hours' WHERE key LIKE 'forgot_ip:%'`,
    );
    expect(await limiter.hit(rule, '203.0.113.7')).toEqual({ allowed: true });
    const { rows } = await admin.pool.query(
      `SELECT hits FROM auth_rate_limit WHERE key LIKE 'forgot_ip:%'`,
    );
    expect(rows).toEqual([{ hits: 1 }]);
  });

  it('keeps counters per rule and per key separate', async () => {
    const rule = RULES.registerIp; // 10 per hour
    for (let i = 0; i < 11; i++) await limiter.hit(rule, '198.51.100.1');
    expect((await limiter.hit(rule, '198.51.100.1')).allowed).toBe(false);
    expect((await limiter.hit(rule, '198.51.100.2')).allowed).toBe(true);
    expect((await limiter.hit(RULES.authIp, '198.51.100.1')).allowed).toBe(true);
  });

  it('locks per account independent of the IP counters', async () => {
    clock = new Date('2026-03-01T10:00:00Z');
    for (let i = 0; i < 9; i++) await limiter.recordFailure(' Mellis@Example.org ');
    expect(await limiter.checkLock('mellis@example.org')).toEqual({ allowed: true });
    // sign-in IP counter is untouched by account failures
    expect(await limiter.hit(RULES.signInIp, 'mellis@example.org')).toEqual({ allowed: true });
    const state = await limiter.recordFailure('mellis@example.org');
    expect(state.failures).toBe(10);
    expect(await limiter.checkLock('MELLIS@example.org')).toEqual({
      allowed: false,
      retryAfterSeconds: 300,
    });
    expect(await limiter.checkLock('other@example.org')).toEqual({ allowed: true });

    clock = new Date(clock.getTime() + 301_000);
    expect(await limiter.checkLock('mellis@example.org')).toEqual({ allowed: true });
    const second = await limiter.recordFailure('mellis@example.org');
    expect(second.level).toBe(2);
    expect(await limiter.checkLock('mellis@example.org')).toEqual({
      allowed: false,
      retryAfterSeconds: 600,
    });

    await limiter.reset('mellis@example.org');
    expect(await limiter.checkLock('mellis@example.org')).toEqual({ allowed: true });
    expect((await limiter.recordFailure('mellis@example.org')).failures).toBe(1);
  });

  it('loses no update under 20 parallel failures', async () => {
    await limiter.reset('race@example.org');
    clock = new Date('2026-03-02T10:00:00Z');
    await Promise.all(Array.from({ length: 20 }, () => limiter.recordFailure('race@example.org')));
    const { rows } = await admin.pool.query<{ failures: number }>(
      `SELECT failures FROM auth_lockout WHERE subject = $1`,
      [limiter.subject('race@example.org')],
    );
    expect(rows[0]?.failures).toBe(20);
  });

  it('stores no plaintext address or IP', async () => {
    const lock = await admin.pool.query<{ subject: string }>(`SELECT subject FROM auth_lockout`);
    const rate = await admin.pool.query<{ key: string }>(`SELECT key FROM auth_rate_limit`);
    const stored = JSON.stringify([...lock.rows, ...rate.rows]);
    expect(stored).not.toContain('example.org');
    expect(stored).not.toContain('203.0.113');
    expect(stored).not.toContain('198.51.100');
    expect(lock.rows.every((r: { subject: string }) => /^[0-9a-f]{64}$/.test(r.subject))).toBe(
      true,
    );
  });
});
