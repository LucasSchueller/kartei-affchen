import { describe, expect, it } from 'vitest';
import { World, makeDevice, newServer } from './harness.test-util.js';
import { createMemoryStore } from '@kartei/core/testing';
import { newId, type Id, type Media } from '@kartei/core';
import {
  createMediaDownloader,
  createMediaUploader,
  mediaUploadQueueFromRepo,
  type MediaUploadError,
  type MediaUploadQueue,
} from './index.js';
import {
  createFakeTusServer,
  createGeneratedBlob,
  type GeneratedBlob,
  sha256Hex,
  type FakeTusOptions,
} from './testing.js';

const KIB = 1024;
const CHUNK = 64 * KIB;

interface Item {
  hash: string;
  mediaId: Id;
  blob: GeneratedBlob;
  state: 'pending' | 'done' | 'failed';
  nextAttemptAt: number;
  error?: string;
}

function makeQueue(items: Item[]): MediaUploadQueue & { items: Item[]; enqueued: number } {
  const q = {
    items,
    enqueued: 0,
    due: (now: number, limit: number) =>
      Promise.resolve(
        items
          .filter((i) => i.state === 'pending' && i.nextAttemptAt <= now)
          .slice(0, limit)
          .map((i) => ({ hash: i.hash, mediaId: i.mediaId })),
      ),
    open: (hash: string) => Promise.resolve(items.find((i) => i.hash === hash)?.blob),
    markDone: (hashes: string[]) => {
      for (const i of items) if (hashes.includes(i.hash)) i.state = 'done';
      return Promise.resolve();
    },
    markRetry: (hash: string, at: number, error: string) => {
      const i = items.find((x) => x.hash === hash);
      if (i) Object.assign(i, { nextAttemptAt: at, error });
      return Promise.resolve();
    },
    markFailed: (hash: string, error: MediaUploadError) => {
      const i = items.find((x) => x.hash === hash);
      if (i) Object.assign(i, { state: 'failed', error });
      return Promise.resolve();
    },
    enqueueAll: () => {
      q.enqueued += 1;
      return Promise.resolve();
    },
  };
  return q;
}

async function item(size: number, seed: number): Promise<Item> {
  const blob = createGeneratedBlob(size, seed);
  return {
    hash: await sha256Hex(blob.bytes(0, size)),
    mediaId: newId(),
    blob,
    state: 'pending',
    nextAttemptAt: 0,
  };
}

function setup(items: Item[], tus: FakeTusOptions = {}) {
  const server = createFakeTusServer(tus);
  const queue = makeQueue(items);
  let t = 1_000_000;
  const uploader = createMediaUploader({
    baseUrl: '',
    accountId: 'u1',
    fetch: server.fetch,
    queue,
    chunkSize: CHUNK,
    now: () => t,
    random: () => 0.5,
  });
  return { server, queue, uploader, advance: (ms: number) => (t += ms) };
}

describe('media uploader (ADR 0018 section 6)', () => {
  it('uploads in 64 KiB chunks and reports the file as done', async () => {
    const a = await item(150 * KIB, 1);
    const { server, uploader, queue } = setup([a]);
    const r = await uploader.run();
    expect(r).toEqual({ uploaded: 1, skipped: 0, failed: 0, retryLater: 0 });
    expect(server.files.get(a.hash)?.length).toBe(150 * KIB);
    expect(server.log.filter((l) => l.method === 'PATCH').map((l) => [l.offset, l.bytes])).toEqual([
      [0, CHUNK],
      [CHUNK, CHUNK],
      [2 * CHUNK, 150 * KIB - 2 * CHUNK],
    ]);
    expect(queue.items[0]?.state).toBe('done');
  });

  it('resumes at the HEAD offset after a mid-chunk abort instead of starting over (section 6, resume)', async () => {
    const a = await item(200 * KIB, 2);
    let aborted = false;
    const { server, uploader } = setup([a], {
      abortPatch: ({ offset }) => {
        if (offset === CHUNK && !aborted) {
          aborted = true;
          return 10 * KIB;
        }
        return undefined;
      },
    });
    const r = await uploader.run();
    expect(r.uploaded).toBe(1);
    const patches = server.log.filter((l) => l.method === 'PATCH');
    // the retry continues exactly where the server's file ended: 64 KiB + the 10 KiB that arrived
    expect(patches.map((p) => p.offset)).toEqual([
      0,
      CHUNK,
      CHUNK + 10 * KIB,
      2 * CHUNK + 10 * KIB,
    ]);
    expect(server.log.some((l) => l.method === 'HEAD')).toBe(true);
    expect(server.files.get(a.hash)).toEqual(a.blob.bytes(0, 200 * KIB));
  });

  it('keeps the entry pending with growing backoff when resuming keeps failing (section 6, backoff)', async () => {
    const a = await item(100 * KIB, 3);
    const { uploader, queue, advance } = setup([a], { abortPatch: () => 1 * KIB });
    expect((await uploader.run()).retryLater).toBe(1);
    expect(a.state).toBe('pending');
    expect(a.nextAttemptAt - 1_000_000).toBe(1_500); // 2 s * (0.5 + 0.5 / 2)
    expect(await queue.due(1_000_000, 10)).toEqual([]);
    advance(1_500);
    await uploader.run();
    expect(a.nextAttemptAt - 1_001_500).toBe(3_000); // 4 s * 0.75, doubled
  });

  it('an image that cannot be read does not stop the images after it', async () => {
    const a = await item(70 * KIB, 41);
    const b = await item(70 * KIB, 42);
    a.blob = {
      ...a.blob,
      slice: () => ({
        arrayBuffer: () => Promise.reject(new DOMException('x', 'NotReadableError')),
      }),
    };
    const { uploader } = setup([a, b]);
    expect(await uploader.run()).toMatchObject({ uploaded: 1, retryLater: 1 });
    expect([a.state, b.state]).toEqual(['pending', 'done']);
  });

  it('an unreadable answer to "missing" marks nothing as uploaded', async () => {
    const a = await item(70 * KIB, 43);
    const { queue } = setup([a]);
    const uploader = createMediaUploader({
      baseUrl: '',
      accountId: 'u1',
      queue,
      now: () => 1_000_000,
      fetch: () => Promise.resolve(new Response('{}', { status: 200 })),
    });
    expect(await uploader.run()).toMatchObject({ skipped: 0, retryLater: 1 });
    expect(a.state).toBe('pending');
  });

  it('gives up after the first image when the connection keeps dropping', async () => {
    const items = [await item(70 * KIB, 44), await item(70 * KIB, 45)];
    const { uploader, server } = setup(items, { abortPatch: () => 0 });
    expect(await uploader.run()).toMatchObject({ uploaded: 0, retryLater: 2 });
    expect(server.partial.size).toBe(1);
  });

  it('skips hashes the server already has via missing (section 2 and 6)', async () => {
    const a = await item(70 * KIB, 4);
    const b = await item(70 * KIB, 5);
    const { server, uploader } = setup([a, b]);
    server.files.set(a.hash, a.blob.bytes(0, a.blob.size));
    const r = await uploader.run();
    expect(r).toEqual({ uploaded: 1, skipped: 1, failed: 0, retryLater: 0 });
    expect(server.log.filter((l) => l.method === 'PATCH').length).toBe(2);
    expect(a.state).toBe('done');
  });

  it('marks a hash mismatch failed and does not offer it again (section 6, final errors)', async () => {
    const a = await item(100 * KIB, 6);
    a.hash = '0'.repeat(64); // bytes do not match the announced hash
    const { server, uploader, queue } = setup([a]);
    const r = await uploader.run();
    expect(r.failed).toBe(1);
    expect(a).toMatchObject({ state: 'failed', error: 'hash_mismatch' });
    const calls = server.log.length;
    expect(await uploader.run()).toEqual({ uploaded: 0, skipped: 0, failed: 0, retryLater: 0 });
    expect(server.log.length).toBe(calls);
    expect(await queue.due(Number.MAX_SAFE_INTEGER, 10)).toEqual([]);
  });

  it('413 file_too_large fails the file, quota_exceeded fails it and stops the run (section 6)', async () => {
    const big = await item(100 * KIB, 7);
    const ok = await item(10 * KIB, 8);
    const small = setup([big, ok], { maxFileBytes: 50 * KIB });
    expect(await small.uploader.run()).toMatchObject({ failed: 1, uploaded: 1 });
    expect(big).toMatchObject({ state: 'failed', error: 'file_too_large' });

    const x = await item(60 * KIB, 9);
    const y = await item(60 * KIB, 10);
    const full = setup([x, y], { quotaBytes: 80 * KIB });
    const r = await full.uploader.run();
    expect(r).toMatchObject({ uploaded: 1, failed: 1, stopped: 'quota_exceeded' });
    expect(y).toMatchObject({ state: 'failed', error: 'quota_exceeded' });
  });

  it('stops on 401 without touching the queue (section 6)', async () => {
    const a = await item(10 * KIB, 11);
    const q = makeQueue([a]);
    const up = createMediaUploader({
      baseUrl: '',
      accountId: 'u1',
      fetch: () => Promise.resolve(new Response(null, { status: 401 })),
      queue: q,
    });
    expect(await up.run()).toMatchObject({ stopped: 'unauthorized', uploaded: 0 });
    expect(a.state).toBe('pending');
  });

  it('re-enqueues everything once a day (section 6, reconciliation)', async () => {
    const { uploader, queue, advance } = setup([]);
    await uploader.run();
    await uploader.run();
    expect(queue.enqueued).toBe(1);
    advance(24 * 3_600_000);
    await uploader.run();
    expect(queue.enqueued).toBe(2);
  });

  it('works through the MediaRepository adapter (section 6, queue port)', async () => {
    const store = createMemoryStore();
    const blob = createGeneratedBlob(90 * KIB, 12);
    const hash = await sha256Hex(blob.bytes(0, blob.size));
    await store.media.put(
      { id: newId(), mime: 'image/png', hash },
      Object.assign(blob, { arrayBuffer: () => blob.slice(0, blob.size).arrayBuffer() }),
    );
    const server = createFakeTusServer();
    const up = createMediaUploader({
      baseUrl: '',
      accountId: 'u1',
      fetch: server.fetch,
      queue: mediaUploadQueueFromRepo(store.media),
      chunkSize: CHUNK,
    });
    expect((await up.run()).uploaded).toBe(1);
    expect(server.files.has(hash)).toBe(true);
    expect(await store.media.listDueUploads(Date.now(), 10)).toEqual([]);
  });
});

describe('media downloader (ADR 0018 section 6, download)', () => {
  async function remote(n: number) {
    const server = createFakeTusServer();
    const records = new Map<Id, Media>();
    const stored = new Map<Id, Blob>();
    for (let i = 0; i < n; i += 1) {
      const b = createGeneratedBlob(5 * KIB, 100 + i);
      const bytes = b.bytes(0, b.size);
      const hash = await sha256Hex(bytes);
      server.files.set(hash, bytes);
      const id = newId();
      records.set(id, { id, mime: 'image/png', hash } as Media);
    }
    const repo = {
      get: (id: Id) => Promise.resolve(records.get(id)),
      putBlob: (id: Id, _h: string, blob: Blob) => {
        stored.set(id, blob);
        return Promise.resolve('stored' as const);
      },
      listMissingBlobs: () =>
        Promise.resolve(
          [...records.values()]
            .filter((m) => !stored.has(m.id))
            .map((m) => ({ id: m.id, hash: m.hash })),
        ),
    };
    const dl = createMediaDownloader({ baseUrl: '', accountId: 'u1', fetch: server.fetch, repo });
    return { server, records, stored, dl };
  }

  it('deduplicates concurrent ensure calls per id', async () => {
    const { server, records, stored, dl } = await remote(1);
    const id = [...records.keys()][0] as Id;
    const results = await Promise.all([dl.ensure(id), dl.ensure(id), dl.ensure(id)]);
    expect(results).toEqual(['ok', 'ok', 'ok']);
    expect(server.log.filter((l) => l.method === 'GET').length).toBe(1);
    expect(stored.size).toBe(1);
  });

  it('reports not_on_server for 404 and offline for network errors', async () => {
    const { server, records, dl } = await remote(2);
    const [a, b] = [...records.keys()] as [Id, Id];
    server.files.delete((records.get(a) as Media).hash);
    expect(await dl.ensure(a)).toBe('not_on_server');
    const down = createMediaDownloader({
      baseUrl: '',
      accountId: 'u1',
      fetch: () => Promise.reject(new TypeError('down')),
      repo: {
        get: (id) => Promise.resolve(records.get(id)),
        putBlob: () => Promise.resolve('stale'),
        listMissingBlobs: () => Promise.resolve([]),
      },
    });
    expect(await down.ensure(b)).toBe('offline');
  });

  it('rejects bytes with the wrong hash (section 6: hash check before putBlob)', async () => {
    const { server, records, stored, dl } = await remote(1);
    const m = [...records.values()][0] as Media;
    server.files.set(m.hash, new Uint8Array(10));
    expect(await dl.ensure(m.id)).toBe('offline');
    expect(stored.size).toBe(0);
  });

  it('prefetchAll loads every missing blob one after the other and reports pending', async () => {
    const { server, stored, records, dl } = await remote(3);
    const r = await dl.prefetchAll();
    expect(r).toEqual({ loaded: 3, pending: 0 });
    expect(stored.size).toBe(3);
    expect(server.log.every((l) => l.method === 'GET')).toBe(true);

    const second = await remote(2);
    const ids = [...second.records.keys()];
    second.server.files.delete((second.records.get(ids[1] as Id) as Media).hash);
    expect(await second.dl.prefetchAll()).toEqual({ loaded: 1, pending: 1 });
    expect(records.size).toBe(3);
  });

  it('prefetchAll skips a damaged image, but stops when the server keeps failing', async () => {
    const one = await remote(4);
    one.server.files.set([...one.records.values()][0]!.hash, new Uint8Array(10));
    expect(await one.dl.prefetchAll()).toEqual({ loaded: 3, pending: 1 });

    const ill = await remote(6);
    for (const m of ill.records.values()) ill.server.files.set(m.hash, new Uint8Array(10));
    expect(await ill.dl.prefetchAll()).toEqual({ loaded: 0, pending: 6 });
    expect(ill.server.log).toHaveLength(3);
  });

  it('prefetchAll stops when aborted', async () => {
    const { stored, dl } = await remote(3);
    const ctl = new AbortController();
    ctl.abort();
    expect(await dl.prefetchAll(ctl.signal)).toEqual({ loaded: 0, pending: 3 });
    expect(stored.size).toBe(0);
  });
});

describe('engine media hooks (ADR 0018 section 6, sync cycle)', () => {
  it('runs afterPush before afterPull and survives a failing hook', async () => {
    const world = new World();
    const calls: string[] = [];
    const errors: unknown[] = [];
    const d = makeDevice(world, newServer(world), {
      engine: {
        media: {
          afterPush: () => {
            calls.push('push');
            return Promise.reject(new Error('boom'));
          },
          afterPull: () => {
            calls.push('pull');
            return Promise.resolve();
          },
          onError: (e) => errors.push(e),
        },
      },
    });
    expect((await d.engine.syncNow()).kind).toBe('ok');
    expect(calls).toEqual(['push', 'pull']);
    expect(errors).toHaveLength(1);
  });
});

describe('account header on media requests (ADR 0018 section 2)', () => {
  it('sends X-Sync-Account on missing, POST, HEAD and PATCH', async () => {
    const a = await item(100 * KIB, 7);
    const seen: Array<string | null> = [];
    const server = createFakeTusServer();
    const spy: typeof fetch = (input, init) => {
      seen.push(new Headers(init?.headers).get('X-Sync-Account'));
      return server.fetch(input, init);
    };
    const uploader = createMediaUploader({
      baseUrl: '',
      accountId: 'u1',
      fetch: spy,
      queue: makeQueue([a]),
      chunkSize: CHUNK,
    });
    expect((await uploader.run()).uploaded).toBe(1);
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(new Set(seen)).toEqual(new Set(['u1']));
  });

  it('stops the uploader when the session belongs to another account', async () => {
    const a = await item(100 * KIB, 8);
    const { server, uploader, queue } = setup([a], { sessionAccount: () => 'u2' });
    const r = await uploader.run();
    expect(r.stopped).toBe('unauthorized');
    expect(r.uploaded).toBe(0);
    expect(server.files.size).toBe(0);
    expect(server.partial.size).toBe(0);
    expect(queue.items[0]?.state).toBe('pending');
  });

  it('the downloader sends the header and stores nothing on a mismatch', async () => {
    const seen: Array<string | null> = [];
    const spy: typeof fetch = (_input, init) => {
      seen.push(new Headers(init?.headers).get('X-Sync-Account'));
      return Promise.resolve(new Response('{"error":"accountMismatch"}', { status: 409 }));
    };
    let stored = 0;
    const dl = createMediaDownloader({
      baseUrl: '',
      accountId: 'u1',
      fetch: spy,
      repo: {
        get: () => Promise.resolve({ id: 'm1', hash: 'a'.repeat(64), mime: 'image/png' } as never),
        putBlob: () => {
          stored += 1;
          return Promise.resolve('stored' as const);
        },
        listMissingBlobs: () => Promise.resolve([]),
      },
    });
    expect(await dl.ensure('m1')).toBe('offline');
    expect(seen).toEqual(['u1']);
    expect(stored).toBe(0);
  });

  it('prefetchAll stops and reports unauthorized on accountMismatch', async () => {
    let calls = 0;
    const spy: typeof fetch = () => {
      calls += 1;
      return Promise.resolve(new Response('{"error":"accountMismatch"}', { status: 409 }));
    };
    const missing = ['m1', 'm2', 'm3'].map((id) => ({ id, hash: 'a'.repeat(64) }));
    const dl = createMediaDownloader({
      baseUrl: '',
      accountId: 'u1',
      fetch: spy,
      repo: {
        get: (id) => Promise.resolve({ id, hash: 'a'.repeat(64), mime: 'image/png' } as never),
        putBlob: () => Promise.resolve('stored' as const),
        listMissingBlobs: () => Promise.resolve(missing as never),
      },
    });
    const r = await dl.prefetchAll();
    expect(r).toEqual({ loaded: 0, pending: 3, stopped: 'unauthorized' });
    expect(calls).toBe(1);
  });
});
