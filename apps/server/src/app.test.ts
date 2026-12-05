import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from './app.js';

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
    expect(Object.keys(body).sort()).toEqual(['database', 'diskFreeBytes', 'status', 'version']);
    expect(body).toMatchObject({ status: 'ok', database: 'ok', version: '1.2.3+abc1234' });
    expect(body['diskFreeBytes']).toBeGreaterThan(0);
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
    const lines: string[] = [];
    const app = make({ accessLog: (l) => lines.push(l) });
    const res = await app.request('/gesund', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    await app.request('/x');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"/x"');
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

describe('/api', () => {
  it('answers unknown API paths with JSON 404', async () => {
    for (const [path, method] of [
      ['/api', 'GET'],
      ['/api/', 'GET'],
      ['/api/unknown', 'GET'],
      ['/api/sync/x/y', 'POST'],
    ] as const) {
      const res = await make().request(path, { method });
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

describe('client IP', () => {
  it('is exposed to the access log, honouring trusted proxies only', async () => {
    const lines: string[] = [];
    const app = make({
      accessLog: (l) => lines.push(l),
      getRemoteAddress: (c) => c.req.header('x-test-remote'),
    });
    await app.request('/a', {
      headers: { 'x-test-remote': '10.0.0.2', 'x-forwarded-for': '198.51.100.9' },
    });
    await app.request('/b', {
      headers: { 'x-test-remote': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' },
    });
    expect(lines[0]).toMatch(/^198\.51\.100\.9 GET "\/a" 200/);
    expect(lines[1]).toMatch(/^203\.0\.113\.7 GET "\/b" 200/);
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

  it('escapes control characters in the access log path', async () => {
    const lines: string[] = [];
    await make({ accessLog: (l) => lines.push(l) }).request('/a%0Afake%20line%1B');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    expect(lines[0]).toContain('\\n');
  });

  it('logs unexpected errors with stack and answers 500 JSON', async () => {
    const logged: string[] = [];
    const app = make({
      errorLog: (m) => logged.push(m),
      getRemoteAddress: () => {
        throw new Error('boom');
      },
    });
    const res = await app.request('/lernen', { headers: { authorization: 'Bearer secret-token' } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('boom');
    expect(logged[0]).toContain('at ');
    expect(logged[0]).not.toContain('secret-token');
  });
});
