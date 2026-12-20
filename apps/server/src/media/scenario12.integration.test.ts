import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createMediaUploader, type MediaUploadQueue } from '@kartei/sync-client';
import { createGeneratedBlob, type GeneratedBlob } from '@kartei/sync-client/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, createHarness, type Harness } from '../auth/harness.testing.js';
import { createMediaRoutes, mediaLimits } from './routes.js';

// Acceptance scenario 12 (ADR 0018 section 7): 8 x 25 MiB through the real server and the real
// uploader, the connection breaks after 60 % of the bytes, the second run resumes.

const MiB = 1024 * 1024;
const FILES = 8;
const FILE_SIZE = 25 * MiB;
const TOTAL = FILES * FILE_SIZE;
const CHUNK = 5 * MiB;
const PIECE = MiB;

let h: Harness;
let dir: string;
let server: ReturnType<typeof serve>;
let base: string;
let user: { id: string; cookie: string };

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'kartei-s12-'));
  h = await createHarness({
    configure: (a, x) =>
      a.route('/', createMediaRoutes(x.auth, { db: x.db, mediaDir: dir, ...mediaLimits(256, 0) })),
  });
  user = await h.newAccount('scenario12@example.org');
  await new Promise<void>((resolve) => {
    server = serve({ fetch: h.app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) => {
      base = `http://127.0.0.1:${info.port}`;
      resolve();
    });
  });
});
afterAll(async () => {
  server.close();
  await h.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Item {
  hash: string;
  mediaId: string;
  blob: GeneratedBlob;
  done: boolean;
  nextAttemptAt: number;
}

function hashOf(blob: GeneratedBlob): string {
  const hash = createHash('sha256');
  for (let i = 0; i < blob.size; i += PIECE) hash.update(blob.bytes(i, i + PIECE));
  return hash.digest('hex');
}

describe('scenario 12: large upload resumes after a dropped connection', () => {
  it('uploads 8 x 25 MiB, resumes at the server offset and stays within memory bounds', async () => {
    const items: Item[] = Array.from({ length: FILES }, (_, i) => {
      const blob = createGeneratedBlob(FILE_SIZE, 1000 + i);
      return { hash: hashOf(blob), mediaId: `m${i}`, blob, done: false, nextAttemptAt: 0 };
    });
    const queue: MediaUploadQueue = {
      due: (now, limit) =>
        Promise.resolve(
          items
            .filter((i) => !i.done && i.nextAttemptAt <= now)
            .slice(0, limit)
            .map((i) => ({ hash: i.hash, mediaId: i.mediaId })),
        ),
      open: (hash) => Promise.resolve(items.find((i) => i.hash === hash)?.blob),
      markDone: (hashes) => {
        for (const i of items) if (hashes.includes(i.hash)) i.done = true;
        return Promise.resolve();
      },
      markRetry: (hash, at) => {
        const i = items.find((x) => x.hash === hash);
        if (i) i.nextAttemptAt = at;
        return Promise.resolve();
      },
      markFailed: () => Promise.resolve(),
      enqueueAll: () => Promise.resolve(),
    };

    let netDown = false;
    let tripped = false;
    let sent = 0;
    const patches: Array<{ hash: string; offset: number }> = [];
    const threshold = TOTAL * 0.6;
    const wrapped: typeof fetch = async (input, init = {}) => {
      if (netDown) throw new TypeError('network down');
      const headers = new Headers(init.headers);
      headers.set('cookie', user.cookie);
      headers.set('origin', BASE);
      if (init.method !== 'PATCH') return fetch(input, { ...init, headers });
      const body = init.body as Uint8Array;
      patches.push({
        hash: (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
          .split('/')
          .pop()!,
        offset: Number(headers.get('upload-offset')),
      });
      let pos = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(ctrl) {
          if (!tripped && sent > threshold) {
            tripped = true;
            netDown = true;
            ctrl.error(new TypeError('connection reset'));
            return;
          }
          if (pos >= body.length) return ctrl.close();
          const piece = body.subarray(pos, pos + PIECE);
          pos += piece.length;
          sent += piece.length;
          ctrl.enqueue(piece);
        },
      });
      return fetch(input, {
        ...init,
        headers,
        body: stream,
        duplex: 'half',
      });
    };

    let clock = 1_000_000;
    const uploader = createMediaUploader({
      baseUrl: base,
      accountId: user.id,
      fetch: wrapped,
      queue,
      chunkSize: CHUNK,
      now: () => clock,
      random: () => 0.5,
    });

    global.gc?.();
    const rssBefore = process.memoryUsage().rss;
    let peak = rssBefore;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 10);
    const t0 = Date.now();
    try {
      const first = await uploader.run();
      expect(first.retryLater).toBeGreaterThan(0);
      expect(first.uploaded).toBe(4);
      expect(items.filter((i) => i.done)).toHaveLength(4);

      const fifth = items[4]!;
      const userDir = path.join(dir, user.id);
      // The client gives up as soon as the connection drops, but the server may still be writing
      // bytes it already received. Wait until the partial file stops growing: the file size is
      // the only truth for the offset (ADR 0018 section 2).
      const partialFile = path.join(userDir, '.partial', fifth.hash);
      let partialSize = (await stat(partialFile)).size;
      for (let i = 0; i < 100; i++) {
        await new Promise((r) => setTimeout(r, 50));
        const next = (await stat(partialFile)).size;
        if (next === partialSize) break;
        partialSize = next;
      }
      const headRes = await fetch(`${base}/api/media/uploads/${fifth.hash}`, {
        method: 'HEAD',
        headers: {
          cookie: user.cookie,
          origin: BASE,
          'tus-resumable': '1.0.0',
          'x-sync-account': user.id,
        },
      });
      const offset = Number(headRes.headers.get('upload-offset'));
      expect(offset).toBeGreaterThan(0);
      expect(offset).toBe(partialSize);

      netDown = false;
      clock += 3_600_000;
      const patchesBefore = patches.length;
      const second = await uploader.run();
      expect(second).toMatchObject({ failed: 0, retryLater: 0 });
      const firstOfFifth = patches.slice(patchesBefore).find((p) => p.hash === fifth.hash);
      expect(firstOfFifth?.offset).toBe(offset);
      expect(sent).toBeLessThanOrEqual(TOTAL + CHUNK);
    } finally {
      clearInterval(timer);
    }
    const duration = Date.now() - t0;
    const growth = peak - rssBefore;
    console.info(`scenario12: ${duration} ms, RSS growth ${(growth / MiB).toFixed(1)} MiB`);

    expect(items.every((i) => i.done)).toBe(true);
    const names = (await readdir(path.join(dir, user.id))).filter((n) => n !== '.partial').sort();
    expect(names).toEqual(items.map((i) => i.hash).sort());
    expect(await readdir(path.join(dir, user.id, '.partial'))).toEqual([]);
    const missing = await fetch(`${base}/api/media/missing`, {
      method: 'POST',
      headers: {
        cookie: user.cookie,
        origin: BASE,
        'x-sync-account': user.id,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ hashes: items.map((i) => i.hash) }),
    });
    expect(await missing.json()).toEqual({ missing: [] });
    expect(growth).toBeLessThan(100 * 1000 * 1000);
  }, 180_000);
});
