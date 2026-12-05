import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { LogEntry } from '@kartei/log';
import { createApp, type AppDeps } from './app.js';
import { defaultWebRoot } from './web-root.js';
import { createServerLogger, redactDbError } from './logging.js';

const BASE = 'https://kartei.example.org';
const dir = mkdtempSync(join(tmpdir(), 'kartei-sec-'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><title>app</title>');
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function capture() {
  const lines: string[] = [];
  const log = createServerLogger('info', (l) => lines.push(l));
  return { lines, log, entries: () => lines.map((l) => JSON.parse(l) as LogEntry) };
}

function make(over: Partial<AppDeps> = {}, withBase = true) {
  return createApp({
    checkDatabase: () => Promise.resolve({ ok: true }),
    trustedProxies: ['10.0.0.0/8'],
    mediaDir: dir,
    version: 'test',
    webRoot: dir,
    ...(withBase ? { baseUrl: BASE } : {}),
    getRemoteAddress: () => '10.0.0.2',
    configure: (app) => {
      app.post('/api/x', (c) => c.json({ ok: true }));
      app.delete('/api/x', (c) => c.json({ ok: true }));
      app.get('/api/x', (c) => c.json({ ok: true }));
      app.post('/api/auth/echo', async (c) => c.json({ n: (await c.req.text()).length }));
      app.get('/boom', () => {
        throw new Error('Failed query: select * from auth_user where email = $1 params: a@b.c');
      });
    },
    ...over,
  });
}

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

describe('csrfGuard', () => {
  it('rejects a POST without Origin and Sec-Fetch-Site', async () => {
    const res = await make().request('/api/x', json({}));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'csrf' });
  });

  it('rejects a foreign Origin, even with Sec-Fetch-Site same-origin', async () => {
    const res = await make().request(
      '/api/x',
      json({}, { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' }),
    );
    expect(res.status).toBe(403);
  });

  it('accepts the BASE_URL origin and Sec-Fetch-Site same-origin without Origin', async () => {
    expect((await make().request('/api/x', json({}, { origin: BASE }))).status).toBe(200);
    expect(
      (await make().request('/api/x', json({}, { 'sec-fetch-site': 'same-origin' }))).status,
    ).toBe(200);
    expect(
      (await make().request('/api/x', json({}, { 'sec-fetch-site': 'cross-site' }))).status,
    ).toBe(403);
  });

  it('lets GET through and guards DELETE like POST', async () => {
    expect((await make().request('/api/x')).status).toBe(200);
    expect((await make().request('/api/x', { method: 'DELETE' })).status).toBe(403);
    expect(
      (await make().request('/api/x', { method: 'DELETE', headers: { origin: BASE } })).status,
    ).toBe(200);
  });

  it('answers 415 for a body that is not JSON', async () => {
    const res = await make().request('/api/x', {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'text/plain' },
      body: 'a=b',
    });
    expect(res.status).toBe(415);
  });

  it('exempts Bearer requests without a cookie, but not with one', async () => {
    const bearer = { authorization: 'Bearer abc' };
    expect((await make().request('/api/x', json({}, bearer))).status).toBe(200);
    expect((await make().request('/api/x', json({}, { ...bearer, cookie: 'a=b' }))).status).toBe(
      403,
    );
  });

  it('does not touch non-API routes', async () => {
    const res = await make().request('/anything', { method: 'POST' });
    expect(res.status).not.toBe(403);
  });
});

describe('csrfGuard content types per prefix', () => {
  const app = () =>
    make({
      configure: (a) => {
        a.post('/api/media/upload', (c) => c.json({ ok: true }));
        a.post('/api/x', (c) => c.json({ ok: true }));
      },
      csrfContentTypes: { '/api/media/upload': ['application/offset+octet-stream'] },
    });
  const post = (path: string, type: string) =>
    app().request(path, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': type },
      body: 'x',
    });

  it('accepts only the listed type under the prefix', async () => {
    expect((await post('/api/media/upload', 'application/offset+octet-stream')).status).toBe(200);
    expect((await post('/api/media/upload', 'application/json')).status).toBe(415);
  });

  it('keeps JSON as default elsewhere, and Origin applies under the prefix too', async () => {
    expect((await post('/api/x', 'application/json')).status).toBe(200);
    expect((await post('/api/x', 'application/offset+octet-stream')).status).toBe(415);
    const res = await app().request('/api/media/upload', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/offset+octet-stream',
      },
      body: 'x',
    });
    expect(res.status).toBe(403);
  });

  it('never treats Authorization as a session when a cookie is present', async () => {
    const res = await app().request('/api/x', {
      method: 'POST',
      headers: { authorization: 'Bearer t', cookie: 's=1', 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(403);
  });
});

describe('body limit', () => {
  it('rejects more than 16 KB on /api/auth/* with 413, accepts less', async () => {
    const headers = { origin: BASE, 'content-type': 'application/json' };
    const big = await make().request('/api/auth/echo', {
      method: 'POST',
      headers,
      body: 'x'.repeat(16 * 1024 + 1),
    });
    expect(big.status).toBe(413);
    const ok = await make().request('/api/auth/echo', {
      method: 'POST',
      headers,
      body: 'x'.repeat(16 * 1024),
    });
    expect(ok.status).toBe(200);
  });
});

describe('/api/admin body limit and missing BASE_URL', () => {
  it('rejects more than 16 KB on /api/admin/*', async () => {
    const app = make({
      configure: (a) => {
        a.post('/api/admin/x', (c) => c.json({ ok: true }));
      },
    });
    const headers = { origin: BASE, 'content-type': 'application/json' };
    const big = await app.request('/api/admin/x', {
      method: 'POST',
      headers,
      body: 'x'.repeat(16 * 1024 + 1),
    });
    expect(big.status).toBe(413);
  });

  it('runs without BASE_URL: reads work, Origin never matches, same-origin fetches pass', async () => {
    const app = make({}, false);
    expect((await app.request('/api/x')).status).toBe(200);
    expect((await app.request('/api/x', json({}, { origin: BASE }))).status).toBe(403);
    expect(
      (await app.request('/api/x', json({}, { 'sec-fetch-site': 'same-origin' }))).status,
    ).toBe(200);
  });
});

describe('CSP against the built web app', () => {
  it('serves the real index.html with a CSP that fits the app', async () => {
    const res = await make({ webRoot: defaultWebRoot() }).request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<script type="module"');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/); // no inline scripts
    const csp = res.headers.get('content-security-policy') ?? '';
    const directive = (name: string) =>
      csp
        .split(';')
        .map((d) => d.trim().split(/\s+/))
        .find(([n]) => n === name) ?? [];
    expect(directive('img-src')).toEqual(expect.arrayContaining(["'self'", 'blob:', 'data:']));
    expect(directive('worker-src')).toEqual(expect.arrayContaining(["'self'", 'blob:']));
    expect(directive('script-src')).toEqual(
      expect.arrayContaining(["'self'", "'wasm-unsafe-eval'"]),
    );
    expect(directive('manifest-src')).toContain("'self'");
    expect(directive('script-src')).not.toContain("'unsafe-inline'");
  });
});

describe('security headers', () => {
  it('sets CSP and X-Frame-Options on HTML, not on JSON', async () => {
    const html = await make().request('/');
    expect(html.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(html.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html.headers.get('x-frame-options')).toBe('DENY');
    expect(html.headers.get('x-content-type-options')).toBe('nosniff');
    const api = await make().request('/api/x');
    expect(api.headers.get('content-security-policy')).toBeNull();
  });

  it('sends no-store for /api/*, including 404 and mutating requests', async () => {
    expect((await make().request('/api/x')).headers.get('cache-control')).toBe('no-store');
    expect((await make().request('/api/missing')).headers.get('cache-control')).toBe('no-store');
    expect((await make().request('/api/x', json({}))).headers.get('cache-control')).toBe(
      'no-store',
    );
  });
});

describe('untrusted X-Forwarded-For', () => {
  it('warns exactly once per process and never logs the address', async () => {
    const { log, lines, entries } = capture();
    const app = make({ log, getRemoteAddress: () => '203.0.113.7' });
    const h = { 'x-forwarded-for': '198.51.100.99' };
    await app.request('/api/x', { headers: h });
    await app.request('/api/x', { headers: h });
    const warns = entries().filter((e) => e.msg === 'proxy.untrusted_forwarded_for');
    expect(warns).toHaveLength(1);
    expect(warns[0]?.level).toBe('warn');
    expect(lines.join('\n')).not.toContain('198.51.100.99');
    expect(lines.join('\n')).not.toContain('203.0.113.7');
  });

  it('stays quiet for trusted proxies and requests without the header', async () => {
    const { log, entries } = capture();
    const app = make({ log });
    await app.request('/api/x', { headers: { 'x-forwarded-for': '198.51.100.99' } });
    const other = make({ log, getRemoteAddress: () => '203.0.113.7' });
    await other.request('/api/x');
    expect(entries().filter((e) => e.msg === 'proxy.untrusted_forwarded_for')).toHaveLength(0);
  });
});

describe('Failed query scrubbing', () => {
  it('does not log parameters of a failed query', async () => {
    const { log, lines } = capture();
    const res = await make({ log }).request('/boom');
    expect(res.status).toBe(500);
    const out = lines.join('\n');
    expect(out).toContain('unhandled request error');
    expect(out).not.toContain('a@b.c');
    expect(out).not.toContain('auth_user');
  });

  it('keeps the Postgres code of the cause and leaves other errors alone', () => {
    const cause = Object.assign(new Error('duplicate key (email)=(a@b.c)'), { code: '23505' });
    const wrapped = new Error('Failed query: insert … params: a@b.c', { cause });
    const out = redactDbError(wrapped) as Error & { code?: string };
    expect(out.code).toBe('23505');
    expect(out.message).toBe('database query failed');
    expect(out.message).not.toContain('a@b.c');
    const plain = new Error('boom');
    expect(redactDbError(plain)).toBe(plain);
  });
});
