import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Smoke test against the running Docker image (scripts/smoke.sh sets E2E_BASE_URL, ADR 0004).
// Without E2E_BASE_URL the Playwright config does not select this file.

test('/gesund reports a healthy server and database', async ({ request }) => {
  const res = await request.get('/gesund');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('no-store');
  const body = (await res.json()) as Record<string, unknown>;
  expect(body['status']).toBe('ok');
  expect(body['database']).toBe('ok');
  const expected = process.env['E2E_EXPECT_VERSION'];
  if (expected) expect(body['version']).toBe(expected);
});

test('unknown routes: SPA fallback, 404 JSON for /api, 404 for missing assets', async ({
  request,
}) => {
  const spa = await request.get('/irgendein/pfad');
  expect(spa.status()).toBe(200);
  expect(spa.headers()['content-type']).toContain('text/html');

  const api = await request.get('/api/fehlt');
  expect(api.status()).toBe(404);
  expect(api.headers()['content-type']).toContain('application/json');
  expect(await api.json()).toEqual({ error: 'not_found' });

  const asset = await request.get('/assets/fehlt.js');
  expect(asset.status()).toBe(404);
  expect(asset.headers()['content-type'] ?? '').not.toContain('text/html');
});

test('cache headers of the shell and of hashed assets', async ({ request }) => {
  const index = await request.get('/');
  expect(index.status()).toBe(200);
  expect(index.headers()['cache-control']).toBe('no-cache');
  expect(index.headers()['etag']).toBeTruthy();

  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  expect(sw.headers()['cache-control']).toBe('no-cache');

  const html = await index.text();
  const asset = /\/assets\/[^"']+\.js/.exec(html)?.[0];
  expect(asset).toBeDefined();
  const res = await request.get(asset as string);
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
});

test('offers its own version to the packaged app, complete and undamaged', async ({ request }) => {
  const health = (await (await request.get('/gesund')).json()) as { version: string };
  const res = await request.get('/app-stand/stand.json');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('no-cache');
  const stand = (await res.json()) as { version: string; file: string; sha256: string };
  expect(health.version.split('+')[0]).toBe(stand.version);
  const zip = await request.get(`/app-stand/${stand.file}`);
  expect(zip.status()).toBe(200);
  expect(
    createHash('sha256')
      .update(await zip.body())
      .digest('hex'),
  ).toBe(stand.sha256);
});

test('accounts are on in the smoke setup and the sign-in page is served', async ({
  request,
  page,
}) => {
  const health = (await (await request.get('/gesund')).json()) as Record<string, unknown>;
  expect(health['accounts']).toBe(true);

  const me = await request.get('/api/auth/me');
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ user: null, server: { registrationMode: 'invite' } });

  await page.goto('/anmelden');
  await expect(page.getByLabel('E-Mail-Adresse')).toBeVisible();
});

test('security headers are set', async ({ request }) => {
  const res = await request.get('/');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
});
