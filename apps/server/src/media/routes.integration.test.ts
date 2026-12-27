import { createHash, randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, createHarness, type Harness } from '../auth/harness.testing.js';
import { expireStaleUploads } from './cleanup.js';
import { createMediaRoutes, mediaLimits, TUS_CONTENT_TYPE } from './routes.js';

// Tests for ADR 0018 sections 2, 3, 4 and 5 (upload expiry) against a real Postgres.

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const b64 = (s: string): string => Buffer.from(s).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A file that passes the magic byte check (PNG signature, random rest). */
const png = (size: number): Buffer => Buffer.concat([PNG, randomBytes(size - PNG.length)]);

let h: Harness;
let dir: string;
let alice: { id: string; cookie: string };
let bob: { id: string; cookie: string };

function setup(quotaMb = 2048, maxMb = 32) {
  return (
    a: Parameters<NonNullable<Parameters<typeof createHarness>[0]>['configure'] & object>[0],
    x: { auth: Harness['auth']; db: Harness['runtime']['db'] },
  ) =>
    a.route(
      '/',
      createMediaRoutes(x.auth, { db: x.db, mediaDir: dir, ...mediaLimits(maxMb, quotaMb) }),
    );
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'kartei-media-'));
  h = await createHarness({ configure: setup() });
  alice = await h.newAccount('alice@example.org');
  bob = await h.newAccount('bob@example.org');
});
afterAll(async () => {
  await h.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Opts {
  cookie?: string | null;
  headers?: Record<string, string>;
  body?: RequestInit['body'];
  tus?: boolean;
  /** `X-Sync-Account`; default is the user of the cookie, `null` omits the header. */
  account?: string | null;
}
const call = (method: string, url: string, o: Opts = {}): Promise<Response> => {
  const headers = new Headers({ origin: BASE, ...o.headers });
  const cookie = o.cookie === undefined ? alice.cookie : o.cookie;
  if (cookie) headers.set('cookie', cookie);
  const account = o.account === undefined ? (cookie === bob.cookie ? bob.id : alice.id) : o.account;
  if (account !== null) headers.set('x-sync-account', account);
  if (o.tus !== false && method !== 'GET') headers.set('tus-resumable', '1.0.0');
  const init: RequestInit & { duplex?: 'half' } = { method, headers };
  if (o.body !== undefined) {
    init.body = o.body;
    init.duplex = 'half';
  }
  return Promise.resolve(h.app.request(url, init));
};
const create = (
  data: Buffer,
  o: { cookie?: string; mime?: string; hash?: string; length?: number } = {},
) =>
  call('POST', '/api/media/uploads', {
    ...(o.cookie === undefined ? {} : { cookie: o.cookie }),
    headers: {
      'upload-length': String(o.length ?? data.length),
      'upload-metadata': `hash ${b64(o.hash ?? sha(data))},type ${b64(o.mime ?? 'image/png')}`,
    },
  });
const patch = (
  hash: string,
  offset: number,
  body: NonNullable<RequestInit['body']>,
  cookie?: string,
) =>
  call('PATCH', `/api/media/uploads/${hash}`, {
    ...(cookie === undefined ? {} : { cookie }),
    headers: { 'upload-offset': String(offset), 'content-type': TUS_CONTENT_TYPE },
    body,
  });
const head = (hash: string, cookie?: string) =>
  call('HEAD', `/api/media/uploads/${hash}`, cookie === undefined ? {} : { cookie });
const missing = async (hashes: string[], cookie?: string): Promise<string[]> => {
  const res = await call('POST', '/api/media/missing', {
    ...(cookie === undefined ? {} : { cookie }),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ hashes }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { missing: string[] }).missing;
};
const upload = async (data: Buffer, cookie?: string, mime = 'image/png'): Promise<string> => {
  const hash = sha(data);
  expect((await create(data, { ...(cookie === undefined ? {} : { cookie }), mime })).status).toBe(
    201,
  );
  expect((await patch(hash, 0, data, cookie)).status).toBe(204);
  return hash;
};
const partialDir = (user: string): string => path.join(dir, user, '.partial');
const rows = async (table: 'media_blobs' | 'media_uploads', user: string): Promise<number> =>
  (await h.owner.db.execute(sql.raw(`SELECT 1 FROM ${table} WHERE user_id = '${user}'`))).rows
    .length;

describe('account binding (ADR 0018 section 2, ADR 0017 section 10)', () => {
  it('answers 409 accountMismatch on every endpoint and writes nothing', async () => {
    const data = png(400);
    const hash = sha(data);
    const before = [await rows('media_blobs', bob.id), await rows('media_uploads', bob.id)];
    const wrong = { cookie: bob.cookie, account: alice.id };
    const calls: Array<[string, string, Opts]> = [
      [
        'POST',
        '/api/media/missing',
        {
          ...wrong,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ hashes: [hash] }),
        },
      ],
      [
        'POST',
        '/api/media/uploads',
        {
          ...wrong,
          headers: {
            'upload-length': String(data.length),
            'upload-metadata': `hash ${b64(hash)},type ${b64('image/png')}`,
          },
        },
      ],
      ['HEAD', `/api/media/uploads/${hash}`, wrong],
      [
        'PATCH',
        `/api/media/uploads/${hash}`,
        {
          ...wrong,
          headers: { 'upload-offset': '0', 'content-type': TUS_CONTENT_TYPE },
          body: data,
        },
      ],
      ['DELETE', `/api/media/uploads/${hash}`, wrong],
      ['GET', `/api/media/${hash}`, wrong],
    ];
    for (const [method, url, o] of calls) {
      const res = await call(method, url, o);
      expect([method, res.status]).toEqual([method, 409]);
      if (method !== 'HEAD') expect(await res.json()).toEqual({ error: 'accountMismatch' });
    }
    expect([await rows('media_blobs', bob.id), await rows('media_uploads', bob.id)]).toEqual(
      before,
    );
  });

  it('does not serve a blob of the cookie user when the client expects another account', async () => {
    const hash = await upload(png(300), bob.cookie);
    const res = await call('GET', `/api/media/${hash}`, { cookie: bob.cookie, account: alice.id });
    expect(res.status).toBe(409);
    expect((await call('GET', `/api/media/${hash}`, { cookie: bob.cookie })).status).toBe(200);
  });

  it('answers 400 accountHeaderRequired without the header', async () => {
    const hash = sha(Buffer.from('x'));
    for (const [method, url] of [
      ['POST', '/api/media/missing'],
      ['HEAD', `/api/media/uploads/${hash}`],
      ['GET', `/api/media/${hash}`],
    ] as const) {
      const res = await call(method, url, { account: null });
      expect([method, res.status]).toEqual([method, 400]);
    }
  });
});

describe('auth (ADR 0018 section 2)', () => {
  it('answers 401 without a session on every endpoint', async () => {
    const hash = sha(Buffer.from('x'));
    for (const [method, url] of [
      ['POST', '/api/media/missing'],
      ['OPTIONS', '/api/media/uploads'],
      ['POST', '/api/media/uploads'],
      ['HEAD', `/api/media/uploads/${hash}`],
      ['PATCH', `/api/media/uploads/${hash}`],
      ['DELETE', `/api/media/uploads/${hash}`],
      ['GET', `/api/media/${hash}`],
    ] as const) {
      const json = url.endsWith('/missing');
      const res = await call(method, url, {
        cookie: null,
        ...(json ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {}),
      });
      expect(res.status, `${method} ${url}`).toBe(401);
    }
  });

  it('rejects an invalid hash in the path with 400 invalid_hash', async () => {
    expect((await call('GET', '/api/media/not-a-hash')).status).toBe(400);
    expect((await head('A'.repeat(64))).status).toBe(400);
  });

  it('keeps the CSRF guard: a body without the tus content type is 415', async () => {
    const res = await call('PATCH', `/api/media/uploads/${sha(Buffer.from('y'))}`, {
      headers: { 'upload-offset': '0', 'content-type': 'text/plain' },
      body: 'abc',
    });
    expect(res.status).toBe(415);
  });
});

describe('OPTIONS and creation (ADR 0018 section 2)', () => {
  it('announces the tus subset and the maximal size', async () => {
    const res = await call('OPTIONS', '/api/media/uploads', { tus: false });
    expect(res.status).toBe(204);
    expect(res.headers.get('tus-version')).toBe('1.0.0');
    expect(res.headers.get('tus-extension')).toBe('creation,termination,expiration');
    expect(res.headers.get('tus-max-size')).toBe(String(32 * 1024 * 1024));
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a missing Tus-Resumable header with 412', async () => {
    expect(
      (await call('HEAD', `/api/media/uploads/${sha(Buffer.from('z'))}`, { tus: false })).status,
    ).toBe(412);
  });

  it('validates length, type and hash: 413 file_too_large, 415, 400', async () => {
    const data = png(64);
    const tooBig = await create(data, { length: 32 * 1024 * 1024 + 1 });
    expect(tooBig.status).toBe(413);
    expect(await tooBig.json()).toEqual({ error: 'file_too_large' });
    expect((await create(data, { mime: 'image/svg+xml' })).status).toBe(415);
    expect((await create(data, { hash: 'abc' })).status).toBe(400);
    expect((await create(data, { length: 0 })).status).toBe(400);
  });

  it('creates an upload twice with the same Location and rejects another length (409 length_mismatch)', async () => {
    const data = png(100);
    const first = await create(data);
    expect(first.status).toBe(201);
    expect(first.headers.get('location')).toBe(`/api/media/uploads/${sha(data)}`);
    expect(first.headers.get('upload-expires')).not.toBeNull();
    const again = await create(data);
    expect(again.status).toBe(201);
    expect(again.headers.get('location')).toBe(first.headers.get('location'));
    expect(await rows('media_uploads', alice.id)).toBeGreaterThan(0);
    const other = await create(data, { length: 101 });
    expect(other.status).toBe(409);
    expect(await other.json()).toEqual({ error: 'length_mismatch' });
  });
});

describe('PATCH (ADR 0018 section 2)', () => {
  it('uploads in two pieces, verifies, moves atomically and leaves .partial empty', async () => {
    const data = png(3000);
    const hash = sha(data);
    await create(data);
    const first = await patch(hash, 0, data.subarray(0, 1000));
    expect(first.status).toBe(204);
    expect(first.headers.get('upload-offset')).toBe('1000');
    expect((await head(hash)).headers.get('upload-offset')).toBe('1000');
    expect((await head(hash)).headers.get('upload-length')).toBe('3000');
    const last = await patch(hash, 1000, data.subarray(1000));
    expect(last.status).toBe(204);
    expect(last.headers.get('upload-offset')).toBe('3000');
    expect(await readFile(path.join(dir, alice.id, hash))).toEqual(data);
    expect(await readdir(partialDir(alice.id))).not.toContain(hash);
    const done = await head(hash);
    expect(done.status).toBe(200);
    expect(done.headers.get('upload-offset')).toBe('3000');
    // Creating it again reports "done" without a new upload.
    const again = await create(data);
    expect(again.status).toBe(201);
    expect(again.headers.get('upload-offset')).toBe('3000');
    expect(await missing([hash])).toEqual([]);
  });

  it('409 offset_mismatch carries the real offset, and the lease is released', async () => {
    const data = png(2000);
    const hash = sha(data);
    await create(data);
    await patch(hash, 0, data.subarray(0, 500));
    const res = await patch(hash, 100, data.subarray(100, 700));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'offset_mismatch' });
    expect(res.headers.get('upload-offset')).toBe('500');
    expect((await patch(hash, 500, data.subarray(500))).status).toBe(204);
  });

  it('takes the offset from the file on disk, not from a counter', async () => {
    const data = png(2000);
    const hash = sha(data);
    await create(data);
    await patch(hash, 0, data.subarray(0, 800));
    truncateSync(path.join(partialDir(alice.id), hash), 300);
    expect((await head(hash)).headers.get('upload-offset')).toBe('300');
  });

  it('400 length_exceeded when more bytes arrive than announced; nothing of the excess is written', async () => {
    const data = png(1000);
    const hash = sha(data);
    await create(data);
    const res = await patch(hash, 0, Buffer.concat([data, Buffer.from('extra')]));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'length_exceeded' });
    expect((await stat(path.join(partialDir(alice.id), hash))).size).toBeLessThanOrEqual(1000);
    expect(await missing([hash])).toEqual([hash]);
  });

  it('460 hash_mismatch removes the partial file and the row', async () => {
    const data = png(1500);
    const wrong = png(1500);
    await create(data);
    const res = await patch(sha(data), 0, wrong);
    expect(res.status).toBe(460);
    expect(await res.json()).toEqual({ error: 'hash_mismatch' });
    expect((await readdir(partialDir(alice.id))).includes(sha(data))).toBe(false);
    expect((await head(sha(data))).status).toBe(404);
  });

  it('415 when the bytes do not fit the declared type (magic bytes)', async () => {
    const data = randomBytes(400); // right hash, no PNG signature
    await create(data);
    const res = await patch(sha(data), 0, data);
    expect(res.status).toBe(415);
    expect(await missing([sha(data)])).toEqual([sha(data)]);
    expect((await head(sha(data))).status).toBe(404);
  });

  it('two PATCH at once: the second one gets 409 upload_busy', async () => {
    const data = png(4000);
    const hash = sha(data);
    await create(data);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const slow = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const first = patch(hash, 0, slow);
    controller.enqueue(data.subarray(0, 1000));
    for (let i = 0; i < 100; i += 1) {
      const r = await h.owner.db.execute(
        sql`SELECT 1 FROM media_uploads WHERE hash = ${hash} AND busy_until IS NOT NULL`,
      );
      if (r.rows.length > 0) break;
      await new Promise((r2) => setTimeout(r2, 20));
    }
    const second = await patch(hash, 0, data);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: 'upload_busy' });
    controller.enqueue(data.subarray(1000));
    controller.close();
    expect((await first).status).toBe(204);
    expect(await missing([hash])).toEqual([]);
  });

  it('a PATCH whose lease was taken over stops writing; the second one completes intact', async () => {
    const data = png(700 * 1024);
    const hash = sha(data);
    await create(data);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const slow = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const first = patch(hash, 0, slow);
    const firstPart = 300 * 1024;
    controller.enqueue(data.subarray(0, firstPart));
    for (let i = 0; i < 200; i += 1) {
      const r = await head(hash);
      if (r.headers.get('upload-offset') === String(firstPart)) break;
      await new Promise((r2) => setTimeout(r2, 20));
    }
    // The lease of the first request expires; a retry takes over and finishes the upload.
    await h.owner.db.execute(
      sql`UPDATE media_uploads SET busy_until = now() - interval '1 minute' WHERE hash = ${hash}`,
    );
    const second = await patch(hash, firstPart, data.subarray(firstPart));
    expect(second.status).toBe(204);
    // The first request wakes up later: it must not append, and must not clear anything.
    controller.enqueue(data.subarray(firstPart, firstPart + 300 * 1024));
    controller.close();
    const res = await first;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'upload_busy' });
    const stored = await readFile(path.join(dir, alice.id, hash));
    expect(sha(stored)).toBe(hash);
    expect(await missing([hash])).toEqual([]);
  });

  it('a release by a request without the lease token does not clear the lease', async () => {
    const data = png(2000);
    const hash = sha(data);
    await create(data);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const slow = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const first = patch(hash, 0, slow);
    controller.enqueue(data.subarray(0, 100));
    for (let i = 0; i < 100; i += 1) {
      const r = await h.owner.db.execute(
        sql`SELECT 1 FROM media_uploads WHERE hash = ${hash} AND lease_id IS NOT NULL`,
      );
      if (r.rows.length > 0) break;
      await new Promise((r2) => setTimeout(r2, 20));
    }
    // A foreign lease token (another request took over): the first one must not release it.
    await h.owner.db.execute(
      sql`UPDATE media_uploads SET lease_id = gen_random_uuid() WHERE hash = ${hash}`,
    );
    controller.close();
    expect((await first).status).toBe(409);
    const r = await h.owner.db.execute(
      sql`SELECT busy_until, lease_id FROM media_uploads WHERE hash = ${hash}`,
    );
    expect(r.rows[0]?.['lease_id']).not.toBeNull();
    expect(r.rows[0]?.['busy_until']).not.toBeNull();
  });

  it('allows at most 2 parallel PATCH per user (429), other users are unaffected', async () => {
    const mk = async (n: number) => {
      const data = png(3000 + n);
      await create(data);
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      });
      const res = patch(sha(data), 0, body);
      controller.enqueue(data.subarray(0, 100));
      return { data, controller, res };
    };
    const a = await mk(1);
    const b = await mk(2);
    for (let i = 0; i < 100; i += 1) {
      const r = await h.owner.db.execute(
        sql`SELECT 1 FROM media_uploads WHERE lease_id IS NOT NULL AND hash IN (${sha(a.data)}, ${sha(b.data)})`,
      );
      if (r.rows.length === 2) break;
      await new Promise((r2) => setTimeout(r2, 20));
    }
    const third = png(3100);
    await create(third);
    expect((await patch(sha(third), 0, third)).status).toBe(429);
    const bobData = png(3200);
    await create(bobData, { cookie: bob.cookie });
    expect((await patch(sha(bobData), 0, bobData, bob.cookie)).status).toBe(204);
    for (const x of [a, b]) {
      x.controller.enqueue(x.data.subarray(100));
      x.controller.close();
      expect((await x.res).status).toBe(204);
    }
    expect((await patch(sha(third), 0, third)).status).toBe(204);
  });

  it('a user cannot continue the upload of another user (404)', async () => {
    const data = png(500);
    await create(data);
    expect((await patch(sha(data), 0, data, bob.cookie)).status).toBe(404);
    expect((await head(sha(data), bob.cookie)).status).toBe(404);
  });
});

describe('quota (ADR 0018 section 2 creation 5, section 4)', () => {
  it('413 quota_exceeded counts finished files plus announced uploads', async () => {
    const db2 = await createHarness({ configure: setup(1) });
    try {
      const u = await db2.newAccount('quota@example.org');
      const mk = (len: number) => ({
        'upload-length': String(len),
        'upload-metadata': `hash ${b64(sha(Buffer.from(String(len))))},type ${b64('image/png')}`,
        'tus-resumable': '1.0.0',
        origin: BASE,
        cookie: u.cookie,
        'x-sync-account': u.id,
      });
      const first = await db2.app.request('/api/media/uploads', {
        method: 'POST',
        headers: mk(700 * 1024),
      });
      expect(first.status).toBe(201);
      const second = await db2.app.request('/api/media/uploads', {
        method: 'POST',
        headers: mk(400 * 1024),
      });
      expect(second.status).toBe(413);
      expect(await second.json()).toEqual({ error: 'quota_exceeded' });
    } finally {
      await db2.close();
    }
  });
});

describe('quota race (ADR 0018 section 4)', () => {
  it('parallel creations cannot exceed the quota', async () => {
    const h2 = await createHarness({ configure: setup(1) });
    try {
      const u = await h2.newAccount('quota-race@example.org');
      const len = 300 * 1024;
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          Promise.resolve(
            h2.app.request('/api/media/uploads', {
              method: 'POST',
              headers: {
                'upload-length': String(len),
                'upload-metadata': `hash ${b64(sha(Buffer.from(`race-${i}`)))},type ${b64('image/png')}`,
                'tus-resumable': '1.0.0',
                origin: BASE,
                cookie: u.cookie,
                'x-sync-account': u.id,
              },
            }),
          ),
        ),
      );
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((x) => x === 201)).toHaveLength(3);
      expect(statuses.filter((x) => x === 413)).toHaveLength(5);
    } finally {
      await h2.close();
    }
  });
});

describe('missing (ADR 0018 section 2)', () => {
  it('lists only hashes without row and file, deduplicated, in request order', async () => {
    const have = await upload(png(300));
    const a = sha(Buffer.from('a'));
    const b = sha(Buffer.from('b'));
    expect(await missing([b, have, a, b])).toEqual([b, a]);
  });

  it('reports a row without file as missing', async () => {
    const data = png(310);
    const hash = await upload(data);
    rmSync(path.join(dir, alice.id, hash));
    expect(await missing([hash])).toEqual([hash]);
  });

  it('keeps the row when the disk fails, instead of treating the file as gone', async () => {
    const data = png(315);
    const hash = await upload(data);
    const file = path.join(dir, alice.id, hash);
    rmSync(file);
    // A link to itself: `stat` fails with ELOOP, as it would with EIO on a broken disk.
    symlinkSync(hash, file);
    expect((await create(data)).status).toBe(500);
    // ... and the file does not keep the others from being asked for.
    const unknown = sha(png(316));
    expect(await missing([hash, unknown])).toEqual([unknown]);
    rmSync(file);
    writeFileSync(file, data);
    expect(await missing([hash])).toEqual([]);
  });

  it('is per user: another user does not have the file', async () => {
    const hash = await upload(png(320));
    expect(await missing([hash], bob.cookie)).toEqual([hash]);
  });

  it('400 too_many_hashes above 1000 and invalid_hash for bad entries', async () => {
    const many = Array.from({ length: 1001 }, (_, i) => sha(Buffer.from(String(i))));
    const res = await call('POST', '/api/media/missing', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hashes: many }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too_many_hashes' });
    const bad = await call('POST', '/api/media/missing', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hashes: ['XYZ'] }),
    });
    expect(bad.status).toBe(400);
  });
});

describe('DELETE (ADR 0018 section 2, termination)', () => {
  it('removes an open upload with its partial file, but never a finished file', async () => {
    const open = png(600);
    await create(open);
    await patch(sha(open), 0, open.subarray(0, 100));
    expect((await call('DELETE', `/api/media/uploads/${sha(open)}`)).status).toBe(204);
    expect((await readdir(partialDir(alice.id))).includes(sha(open))).toBe(false);
    expect((await head(sha(open))).status).toBe(404);

    const finished = await upload(png(610));
    expect((await call('DELETE', `/api/media/uploads/${finished}`)).status).toBe(404);
    expect(await missing([finished])).toEqual([]);
  });
});

describe('GET /api/media/<hash> (ADR 0018 section 2)', () => {
  it('serves the file with immutable cache headers and answers If-None-Match with 304', async () => {
    const data = png(2048);
    const hash = await upload(data);
    const res = await call('GET', `/api/media/${hash}`);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(data);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-length')).toBe('2048');
    expect(res.headers.get('etag')).toBe(`"${hash}"`);
    expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(res.headers.get('content-disposition')).toBe('inline');

    const cached = await call('GET', `/api/media/${hash}`, {
      headers: { 'if-none-match': `"${hash}"` },
    });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
  });

  it('user B cannot fetch the hash of user A (404, not even 304)', async () => {
    const hash = await upload(png(700));
    const res = await call('GET', `/api/media/${hash}`, { cookie: bob.cookie });
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const probe = await call('GET', `/api/media/${hash}`, {
      cookie: bob.cookie,
      headers: { 'if-none-match': `"${hash}"` },
    });
    expect(probe.status).toBe(404);
  });

  it('404 when the row exists but the file is gone', async () => {
    const hash = await upload(png(710));
    rmSync(path.join(dir, alice.id, hash));
    expect((await call('GET', `/api/media/${hash}`)).status).toBe(404);
  });
});

describe('expiry of stale uploads (ADR 0018 section 5)', () => {
  it('deletes expired idle uploads, keeps busy and fresh ones, and removes old orphan partials', async () => {
    const mk = async (len: number) => {
      const d = png(len);
      await create(d);
      await patch(sha(d), 0, d.subarray(0, 50));
      return sha(d);
    };
    const expired = await mk(900);
    const busy = await mk(901);
    const fresh = await mk(902);
    await h.owner.db.execute(
      sql`UPDATE media_uploads SET expires_at = now() - interval '1 hour' WHERE hash IN (${expired}, ${busy})`,
    );
    await h.owner.db.execute(
      sql`UPDATE media_uploads SET busy_until = now() + interval '5 minutes' WHERE hash = ${busy}`,
    );
    const orphan = path.join(partialDir(alice.id), 'f'.repeat(64));
    const young = path.join(partialDir(alice.id), 'e'.repeat(64));
    mkdirSync(partialDir(alice.id), { recursive: true });
    writeFileSync(orphan, 'x');
    writeFileSync(young, 'x');
    const old = new Date(Date.now() - 25 * 3_600_000);
    utimesSync(orphan, old, old);

    const res = await expireStaleUploads(h.runtime.db, dir);
    expect(res.expired).toBeGreaterThanOrEqual(1);
    const left = await readdir(partialDir(alice.id));
    expect(left).not.toContain(expired);
    expect(left).toContain(busy);
    expect(left).toContain(fresh);
    expect(left).not.toContain('f'.repeat(64));
    expect(left).toContain('e'.repeat(64));
    expect((await head(expired)).status).toBe(404);
    expect((await head(fresh)).status).toBe(200);
  });
});
