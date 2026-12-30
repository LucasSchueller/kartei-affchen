import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level, LogEntry } from '@kartei/log';
import { createApp, type AppDeps } from './app.js';
import { createServerLogger } from './logging.js';

let root: string;
let webRoot: string;
let mediaDir: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'kartei-app-'));
  webRoot = join(root, 'web');
  mediaDir = join(root, 'media');
  mkdirSync(join(webRoot, 'assets'), { recursive: true });
  mkdirSync(join(webRoot, '.well-known'));
  mkdirSync(mediaDir);
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  writeFileSync(join(webRoot, 'sw.js'), 'self.skipWaiting()');
  writeFileSync(join(webRoot, 'workbox-abc123.js'), '//wb');
  writeFileSync(join(webRoot, 'registerSW.js'), '//reg');
  writeFileSync(join(webRoot, 'manifest.webmanifest'), '{}');
  mkdirSync(join(webRoot, 'app-stand'));
  writeFileSync(join(webRoot, 'app-stand', 'stand.json'), '{}');
  writeFileSync(join(webRoot, 'favicon.svg'), '<svg/>');
  writeFileSync(join(webRoot, 'assets', 'index-AbC123.js'), 'console.log(1)');
  writeFileSync(join(webRoot, '.well-known', 'apple-app-site-association'), '{}');
  writeFileSync(join(webRoot, '.secret'), 'nope');
  writeFileSync(join(root, 'outside.txt'), 'outside');
  writeFileSync(join(webRoot, '.well-known', '.hidden'), 'hidden');
  symlinkSync(join(root, 'outside.txt'), join(webRoot, 'link.txt'));
  symlinkSync(join(webRoot, 'favicon.svg'), join(webRoot, 'inner-link.svg'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Logger that records the JSON lines the stdout sink would write. */
function capture(level: Level = 'info') {
  const lines: string[] = [];
  const log = createServerLogger(level, (l) => lines.push(l));
  return { lines, log, entries: () => lines.map((l) => JSON.parse(l) as LogEntry) };
}

function make(over: Partial<AppDeps> = {}) {
  return createApp({
    checkDatabase: () => Promise.resolve({ ok: true }),
    trustedProxies: ['10.0.0.0/8'],
    mediaDir,
    version: '1.2.3+abc1234',
    webRoot,
    ...over,
  });
}

describe('/gesund', () => {
  it('returns 200 when the database is ok', async () => {
    const res = await make().request('/gesund');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      'accounts',
      'database',
      'diskFreeBytes',
      'status',
      'version',
    ]);
    expect(body['accounts']).toBe(false);
    expect(body).toMatchObject({ status: 'ok', database: 'ok', version: '1.2.3+abc1234' });
    expect(body['diskFreeBytes']).toBeGreaterThan(0);
  });

  it('reports accounts: true once the auth routes are switched on', async () => {
    const body = (await (await make({ accounts: true }).request('/gesund')).json()) as {
      accounts: boolean;
    };
    expect(body.accounts).toBe(true);
  });

  it('answers /api/auth and /api/admin with 503 auth_unconfigured while accounts are off', async () => {
    const app = make();
    for (const path of ['/api/auth/me', '/api/auth/sign-in', '/api/admin', '/api/admin/users']) {
      const res = await app.request(path);
      expect([path, res.status, await res.json()]).toEqual([
        path,
        503,
        { error: 'auth_unconfigured' },
      ]);
    }
    expect((await app.request('/api/anderes')).status).toBe(404);
  });

  it('returns 503 when the database is not ok', async () => {
    const res = await make({ checkDatabase: () => Promise.resolve({ ok: false }) }).request(
      '/gesund',
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: 'error', database: 'error' });
  });

  it('returns 503 without leaking the error when the check throws', async () => {
    const res = await make({
      checkDatabase: () => Promise.reject(new Error('password=hunter2')),
    }).request('/gesund');
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('hunter2');
  });

  it('returns 503 when the check exceeds the time limit', async () => {
    const res = await make({
      checkDatabase: () => new Promise(() => undefined),
      databaseTimeoutMs: 20,
    }).request('/gesund');
    expect(res.status).toBe(503);
  });

  it('reports null disk space for an unreadable directory without changing the status', async () => {
    const res = await make({ mediaDir: join(root, 'does-not-exist') }).request('/gesund');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', diskFreeBytes: null });
  });

  it('answers HEAD without a body and is not access-logged', async () => {
    const { lines, log } = capture();
    const app = make({ log });
    const res = await app.request('/gesund', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    await app.request('/x');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"route":"/x"');
  });
});

describe('static files', () => {
  it('serves index.html at / without caching, with ETag and 304', async () => {
    const app = make();
    const res = await app.request('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    const tag = res.headers.get('etag');
    expect(tag).toBeTruthy();
    const again = await app.request('/', { headers: { 'If-None-Match': tag ?? '' } });
    expect(again.status).toBe(304);
  });

  it('serves hashed assets as immutable', async () => {
    const res = await make().request('/assets/index-AbC123.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(await res.text()).toBe('console.log(1)');
  });

  it.each([
    '/sw.js',
    '/registerSW.js',
    '/workbox-abc123.js',
    '/manifest.webmanifest',
    '/index.html',
    '/app-stand/stand.json',
  ])('does not cache %s', async (path) => {
    const res = await make().request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('gives other files a day', async () => {
    const res = await make().request('/favicon.svg');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
  });

  it('serves .well-known files but no other dotfiles', async () => {
    expect((await make().request('/.well-known/apple-app-site-association')).status).toBe(200);
    expect((await make().request('/.secret')).status).toBe(404);
  });

  it('HEAD returns headers only', async () => {
    const res = await make().request('/assets/index-AbC123.js', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('14');
    expect(await res.text()).toBe('');
  });
});

describe('SPA fallback', () => {
  it('serves index.html for extension-less app routes, uncached', async () => {
    for (const path of ['/lernen', '/karten/abc/bearbeiten', '/einstellungen/']) {
      const res = await make().request(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(await res.text()).toContain('<title>app</title>');
    }
  });

  it('never serves HTML for missing files', async () => {
    for (const path of [
      '/missing.js',
      '/assets/nope-123.js',
      '/assets/nope',
      '/assets',
      '/.well-known/nothing',
      '/favicon.png',
    ]) {
      const res = await make().request(path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get('content-type')).not.toContain('text/html');
    }
  });

  it('does not fall back for POST', async () => {
    expect((await make().request('/lernen', { method: 'POST' })).status).toBe(404);
  });

  it('returns 404 if the web app is not built', async () => {
    const res = await make({ webRoot: join(root, 'empty') }).request('/lernen');
    expect(res.status).toBe(404);
  });
});

describe('link preview', () => {
  const image = async (path: string, baseUrl?: string) => {
    const web = mkdtempSync(join(root, 'preview-'));
    // The real head of the web app, so a changed tag there cannot silently stay relative.
    writeFileSync(
      join(web, 'index.html'),
      readFileSync(new URL('../../web/index.html', import.meta.url)),
    );
    const res = await make({ webRoot: web, ...(baseUrl ? { baseUrl } : {}) }).request(path);
    const html = await res.text();
    expect(res.headers.get('content-length')).toBe(String(Buffer.byteLength(html)));
    return { html, src: /property="og:image" content="([^"]*)"/.exec(html)?.[1] };
  };

  it('names the image with the address of the server', async () => {
    const base = 'https://kartei.example.org';
    expect((await image('/', base)).src).toBe(`${base}/vorschau.png`);
    expect((await image('/index.html', base)).src).toBe(`${base}/vorschau.png`);
    expect((await image('/')).src).toBe('/vorschau.png');
  });

  it('is the same for every address, so a shared deck link reveals nothing', async () => {
    const base = 'https://kartei.example.org';
    expect((await image('/decks/geheim', base)).html).toBe((await image('/', base)).html);
  });
});

describe('/api', () => {
  it('answers unknown API paths with JSON 404', async () => {
    for (const [path, method] of [
      ['/api', 'GET'],
      ['/api/', 'GET'],
      ['/api/unknown', 'GET'],
      ['/api/sync/x/y', 'POST'],
    ] as const) {
      const res = await make().request(path, {
        method,
        headers: { 'sec-fetch-site': 'same-origin' },
      });
      expect(res.status, path).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
  });
});

describe('path traversal', () => {
  it.each([
    '/../outside.txt',
    '/%2e%2e/outside.txt',
    '/assets/..%2f..%2foutside.txt',
    '/%00',
    '/assets/%5c..%5c..',
    '/%zz',
  ])('rejects %s', async (path) => {
    const res = await make().request(path);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('outside');
  });
});

describe('access log and request ID', () => {
  const remote = (c: { req: { header(n: string): string | undefined } }) =>
    c.req.header('x-test-remote');

  it('writes exactly one JSON line with reqId, status and ms, without the query string', async () => {
    const { log, lines, entries } = capture();
    const res = await make({ log }).request('/api/x?token=abc123&q=Secret');
    expect(res.status).toBe(404);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('abc123');
    expect(lines[0]).not.toContain('Secret');
    const e = entries()[0];
    expect(e).toMatchObject({
      level: 'info',
      msg: 'request',
      scope: 'server',
      fields: { method: 'GET', route: '/api/*', status: 404 },
    });
    expect(typeof e?.fields['ms']).toBe('number');
    expect(e?.fields['reqId']).toBe(res.headers.get('x-request-id'));
  });

  it('never logs headers or bodies', async () => {
    const { log, lines } = capture('debug');
    await make({ log }).request('/api/x', {
      method: 'POST',
      headers: { authorization: 'Bearer abc-secret', cookie: 'sid=cookie-secret' },
      body: 'body-secret',
    });
    expect(lines.join('\n')).not.toMatch(/abc-secret|cookie-secret|body-secret/);
  });

  it('creates a UUIDv7 per request and sets the response header', async () => {
    const app = make();
    const a = (await app.request('/x')).headers.get('x-request-id');
    const b = (await app.request('/x')).headers.get('x-request-id');
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(b).not.toBe(a);
  });

  it('takes over X-Request-Id from a trusted proxy only', async () => {
    const { log, entries } = capture();
    const app = make({ log, getRemoteAddress: remote });
    const trusted = await app.request('/a', {
      headers: { 'x-test-remote': '10.0.0.2', 'x-request-id': 'proxy-id-12345' },
    });
    const foreign = await app.request('/b', {
      headers: { 'x-test-remote': '203.0.113.7', 'x-request-id': 'proxy-id-12345' },
    });
    expect(trusted.headers.get('x-request-id')).toBe('proxy-id-12345');
    expect(foreign.headers.get('x-request-id')).not.toBe('proxy-id-12345');
    expect(entries().map((e) => e.fields['reqId'])).toEqual([
      'proxy-id-12345',
      foreign.headers.get('x-request-id'),
    ]);
  });

  it('replaces malformed IDs even from trusted proxies and keeps the 128 character limit', async () => {
    const app = make({ getRemoteAddress: remote });
    for (const bad of ['short', 'x'.repeat(129), 'has space here', 'umlaut-\u00e4-id']) {
      const res = await app.request('/a', {
        headers: { 'x-test-remote': '10.0.0.2', 'x-request-id': bad },
      });
      expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    }
    const max = 'a'.repeat(128);
    const ok = await app.request('/a', {
      headers: { 'x-test-remote': '10.0.0.2', 'x-request-id': max },
    });
    expect(ok.headers.get('x-request-id')).toBe(max);
  });
});

describe('log levels', () => {
  it('warn and error suppress access lines, debug and info keep them', async () => {
    for (const level of ['warn', 'error'] as const) {
      const c = capture(level);
      await make({ log: c.log }).request('/x');
      expect(c.lines).toHaveLength(0);
    }
    for (const level of ['debug', 'info'] as const) {
      const c = capture(level);
      await make({ log: c.log }).request('/x');
      expect(c.lines).toHaveLength(1);
    }
  });
});

describe('hardening', () => {
  it('does not follow symlinks out of the web root', async () => {
    const res = await make().request('/link.txt');
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('outside');
  });

  it('serves symlinks that stay inside the web root', async () => {
    expect((await make().request('/inner-link.svg')).status).toBe(200);
  });

  it('does not serve dotfiles below .well-known', async () => {
    expect((await make().request('/.well-known/.hidden')).status).toBe(404);
    expect((await make().request('/x/.well-known/apple-app-site-association')).status).toBe(404);
  });

  it('escapes control characters in the logged route', async () => {
    const c = capture();
    await make({ log: c.log }).request('/a%0Afake%20line%1B');
    expect(c.lines).toHaveLength(1);
    expect(c.lines[0]).not.toContain('\n');
    expect(c.entries()[0]?.fields['route']).toContain('\n');
  });

  it('answers unexpected errors with 500 { error, requestId } and logs the same ID without secrets', async () => {
    const { log, lines, entries } = capture();
    const app = make({
      log,
      configure: (a) =>
        a.get('/boom/:id', () => {
          throw new Error('boom postgres://user:pw-secret@db/x?password=hunter2');
        }),
    });
    const res = await app.request('/boom/42?token=zzz', {
      headers: { authorization: 'Bearer secret-token' },
    });
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; requestId: string };
    expect(body.error).toBe('internal_error');
    expect(body.requestId).toBe(res.headers.get('x-request-id'));
    const err = entries().find((e) => e.level === 'error');
    expect(err).toMatchObject({
      msg: 'unhandled request error',
      fields: { reqId: body.requestId, route: '/boom/:id', method: 'GET' },
      err: { name: 'Error' },
    });
    expect(err?.err?.stack).toContain('at ');
    expect(lines.join('\n')).not.toMatch(/pw-secret|hunter2|secret-token|zzz/);
  });
});
