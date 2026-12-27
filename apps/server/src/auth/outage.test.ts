import { createAuth } from '@kartei/auth';
import { createDb } from '@kartei/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createServerLogger } from '../logging.js';
import { createAuthRoutes } from './routes.js';

const BASE = 'https://kartei.example';
const lines: string[] = [];
// Nothing listens on port 1: the state while Postgres restarts.
let runtime: ReturnType<typeof createDb>;
beforeAll(() => {
  runtime = createDb('postgres://kartei_app:pw-secret@127.0.0.1:1/kartei');
});
afterAll(() => runtime.pool.end());

it('answers a sign-in during a database outage with 503 and logs only the code', async () => {
  const log = createServerLogger('debug', (line) => lines.push(line));
  const auth = createAuth({
    db: runtime.db,
    baseUrl: BASE,
    secret: 'outage-secret-that-is-long-enough-for-hkdf',
    registrationMode: 'invite',
    adminEmails: [],
    log,
    mediaDir: '/nonexistent',
    sendResetLink: null,
  });
  const app = createApp({
    checkDatabase: () => Promise.resolve({ ok: false }),
    trustedProxies: [],
    baseUrl: BASE,
    mediaDir: '/nonexistent',
    version: 'test',
    webRoot: '/nonexistent',
    log,
    accounts: true,
    getRemoteAddress: () => '203.0.113.7',
    configure: (a) =>
      a.route('/', createAuthRoutes(auth, { registrationMode: 'invite', mail: false })),
  });
  const res = await app.request('/api/auth/sign-in', {
    method: 'POST',
    headers: { origin: BASE, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'someone@example.org', password: 'a-long-enough-password' }),
  });
  expect(res.status).toBe(503);
  expect(res.headers.get('retry-after')).toBe('10');
  expect(await res.json()).toMatchObject({ error: 'unavailable' });
  const out = lines.join('\n');
  expect(out).toContain('ECONNREFUSED');
  expect(out).not.toMatch(/someone@example|pw-secret/);
});
