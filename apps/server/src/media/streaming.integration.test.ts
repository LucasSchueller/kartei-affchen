import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, createHarness, type Harness } from '../auth/harness.testing.js';
import { createMediaRoutes, mediaLimits, TUS_CONTENT_TYPE } from './routes.js';

// ADR 0018 section 2 (PATCH 3) and section 9 step 1: a 200 MiB PATCH through @hono/node-server
// streams to disk; the server process must not buffer it.

const MiB = 1024 * 1024;
const SIZE = 200 * MiB;
const piece = Buffer.alloc(MiB, 0x5a);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(piece);

let h: Harness;
let dir: string;
let server: ReturnType<typeof serve>;
let port: number;
let user: { id: string; cookie: string };

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'kartei-stream-'));
  h = await createHarness({
    configure: (a, x) =>
      a.route('/', createMediaRoutes(x.auth, { db: x.db, mediaDir: dir, ...mediaLimits(256, 0) })),
  });
  user = await h.newAccount('stream@example.org');
  await new Promise<void>((resolve) => {
    server = serve({ fetch: h.app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) => {
      port = info.port;
      resolve();
    });
  });
});
afterAll(async () => {
  server.close();
  await h.close();
  rmSync(dir, { recursive: true, force: true });
});

const send = (
  method: string,
  url: string,
  headers: Record<string, string | number>,
  body?: () => Iterable<Buffer>,
) =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const req = http.request(
      {
        port,
        host: '127.0.0.1',
        method,
        path: url,
        headers: {
          origin: BASE,
          cookie: user.cookie,
          'x-sync-account': user.id,
          'tus-resumable': '1.0.0',
          ...headers,
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
      },
    );
    req.on('error', reject);
    if (!body) return void req.end();
    void (async () => {
      for (const chunk of body())
        if (!req.write(chunk)) await new Promise((r) => req.once('drain', r));
      req.end();
    })();
  });

describe('streaming upload (ADR 0018 section 2, PATCH 3)', () => {
  it('writes a 200 MiB PATCH to disk with an RSS growth below 100 MB', async () => {
    const hash = createHash('sha256');
    for (let i = 0; i < SIZE / MiB; i += 1) hash.update(piece);
    const digest = hash.digest('hex');
    const meta = `hash ${Buffer.from(digest).toString('base64')},type ${Buffer.from('image/png').toString('base64')}`;
    const created = await send('POST', '/api/media/uploads', {
      'upload-length': SIZE,
      'upload-metadata': meta,
    });
    expect(created.status).toBe(201);

    global.gc?.();
    const before = process.memoryUsage().rss;
    let peak = before;
    const timer = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 10);
    const res = await send(
      'PATCH',
      `/api/media/uploads/${digest}`,
      { 'upload-offset': 0, 'content-type': TUS_CONTENT_TYPE, 'content-length': SIZE },
      function* () {
        for (let i = 0; i < SIZE / MiB; i += 1) yield piece;
      },
    );
    clearInterval(timer);
    expect(res.status).toBe(204);
    expect(res.headers['upload-offset']).toBe(String(SIZE));
    expect((await stat(path.join(dir, user.id, digest))).size).toBe(SIZE);
    expect(await readdir(path.join(dir, user.id, '.partial'))).toEqual([]);
    expect(peak - before).toBeLessThan(100 * 1000 * 1000);
  }, 60_000);
});
