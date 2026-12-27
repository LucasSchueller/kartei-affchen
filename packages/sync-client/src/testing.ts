import { SYNC_ACCOUNT_HEADER, SYNC_PROTOCOL_VERSION } from '@kartei/sync-protocol';
import { SyncServerError, type MemorySyncServer } from '@kartei/sync-protocol/testing';
import { SyncTransportError, type SyncRequestContext, type SyncTransport } from './transport.js';
import type { Timers } from './timers.js';

export interface MemoryTransportOptions {
  /** While true every call fails like a lost connection. */
  offline?: () => boolean;
  /** Protocol version the simulated client announces; default is the current one. */
  protocolVersion?: number;
  /** Called with the method name before each call (for counting). */
  onCall?: (method: 'hello' | 'push' | 'pull', itemCount: number) => void;
  /**
   * User id of the simulated session cookie. If set and different from the account the client
   * sends, the call fails with 409 `accountMismatch` like the real server.
   */
  sessionAccount?: () => string;
}

/** In-process transport over a {@link MemorySyncServer} with the real status codes. */
export function createMemoryTransport(
  server: MemorySyncServer,
  opts: MemoryTransportOptions = {},
): SyncTransport {
  const gate = (method: 'hello' | 'push' | 'pull', n: number, ctx?: SyncRequestContext): void => {
    opts.onCall?.(method, n);
    if (opts.offline?.()) throw new SyncTransportError('network down');
    if (ctx?.signal?.aborted) throw new SyncTransportError('aborted');
    const session = opts.sessionAccount?.();
    if (session !== undefined && session !== ctx?.accountId)
      throw new SyncTransportError('account mismatch', 409, 'accountMismatch');
    const v = opts.protocolVersion ?? SYNC_PROTOCOL_VERSION;
    if (v < SYNC_PROTOCOL_VERSION - 1 || v > SYNC_PROTOCOL_VERSION)
      throw new SyncTransportError('upgrade required', 426);
  };
  return {
    hello: (r, ctx) => {
      gate('hello', 0, ctx);
      return Promise.resolve(server.hello(r));
    },
    push: (r, ctx) => {
      gate('push', r.changes.length + r.logs.length, ctx);
      try {
        return Promise.resolve(server.push(r));
      } catch (e) {
        if (e instanceof SyncServerError) throw new SyncTransportError(e.code, e.status, e.code);
        throw e;
      }
    },
    pull: (cursor, limit, deviceId, ctx) => {
      gate('pull', 0, ctx);
      return Promise.resolve(server.pull(cursor, limit, deviceId));
    },
  };
}

/** Manual timers: nothing runs until `advance`. */
export class ManualTimers implements Timers {
  now = 0;
  private nextId = 1;
  private readonly tasks = new Map<number, { at: number; fn: () => void; every?: number }>();

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.now + ms, fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.tasks.delete(h as number);
  }
  setInterval(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.now + ms, fn, every: ms });
    return id;
  }
  clearInterval(h: unknown): void {
    this.tasks.delete(h as number);
  }
  /** Number of scheduled timers. */
  get size(): number {
    return this.tasks.size;
  }
  /** Moves time forward, running due tasks in order; returns after each microtask flush. */
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void; every?: number }] | undefined;
      for (const e of this.tasks) if (e[1].at <= end && (!due || e[1].at < due[1].at)) due = e;
      if (!due) break;
      const [id, t] = due;
      this.now = t.at;
      if (t.every !== undefined) t.at += t.every;
      else this.tasks.delete(id);
      t.fn();
      await flush();
    }
    this.now = end;
  }
}

/** Lets pending promise chains settle. */
export async function flush(times = 500): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

// --- Media (ADR 0018 section 7) -----------------------------------------------------------

/** A blob whose bytes derive from `seed` and the position; `slice` builds only the range. */
export interface GeneratedBlob {
  readonly size: number;
  readonly type: string;
  /** Bytes `[start, end)`, created on demand (nothing is kept). */
  bytes(start: number, end: number): Uint8Array;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

function word(seed: number, index: number): number {
  let x = (Math.imul(index, 0x9e3779b1) ^ seed) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Deterministic pseudo random file that starts with a PNG signature (so server magic byte
 * checks pass). Lets tests send hundreds of MiB without holding them (ADR 0018 section 7).
 */
export function createGeneratedBlob(size: number, seed: number, type = 'image/png'): GeneratedBlob {
  const bytes = (start: number, end: number): Uint8Array => {
    const e = Math.min(end, size);
    const out = new Uint8Array(Math.max(0, e - start));
    for (let i = start; i < e; i += 1) {
      out[i - start] =
        i < PNG_SIGNATURE.length
          ? (PNG_SIGNATURE[i] as number)
          : (word(seed, i >> 2) >>> ((i & 3) * 8)) & 0xff;
    }
    return out;
  };
  return {
    size,
    type,
    bytes,
    slice: (start, end) => ({
      arrayBuffer: () => {
        const b = bytes(start, end);
        return Promise.resolve(
          b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
        );
      },
    }),
  };
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface FakeTusOptions {
  maxFileBytes?: number;
  /** 0 = unlimited. */
  quotaBytes?: number;
  /**
   * Called for every PATCH before its body is stored. Return n to keep only the first n bytes
   * and then fail like a dropped connection (tus keeps what was written).
   */
  abortPatch?: (info: { hash: string; offset: number; length: number }) => number | undefined;
  /** While true every request fails like a lost connection. */
  offline?: () => boolean;
  /** User id of the simulated session; a request for another account gets 409. */
  sessionAccount?: () => string;
}

export interface FakeTusServer {
  fetch: typeof fetch;
  /** Hashes of completed files with their bytes. */
  files: Map<string, Uint8Array>;
  /** Partial uploads, hash to received bytes. */
  partial: Map<string, { length: number; mime: string; data: Uint8Array }>;
  /** Every request in order, for assertions. */
  log: Array<{ method: string; path: string; offset?: number; bytes?: number }>;
}

const reply = (status: number, headers: Record<string, string> = {}, error?: string): Response =>
  new Response(error === undefined ? null : JSON.stringify({ error }), { status, headers });

/** In-process fake of the tus subset and `missing`/`GET` of `apps/server/src/media/routes.ts`. */
export function createFakeTusServer(opts: FakeTusOptions = {}): FakeTusServer {
  const s: FakeTusServer = {
    fetch: undefined as unknown as typeof fetch,
    files: new Map(),
    partial: new Map(),
    log: [],
  };
  const handler = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    if (opts.offline?.()) throw new TypeError('network down');
    const path = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      'http://fake',
    ).pathname;
    const method = init.method ?? 'GET';
    const h = new Headers(init.headers);
    const claimed = h.get(SYNC_ACCOUNT_HEADER);
    if (!claimed) return reply(400, {}, 'accountHeaderRequired');
    if (opts.sessionAccount && opts.sessionAccount() !== claimed)
      return reply(409, {}, 'accountMismatch');
    const entry: FakeTusServer['log'][number] = { method, path };
    s.log.push(entry);
    const hash = /^\/api\/media\/(?:uploads\/)?([0-9a-f]{64})$/.exec(path)?.[1];

    if (method === 'POST' && path === '/api/media/missing') {
      const { hashes } = JSON.parse(init.body as string) as { hashes: string[] };
      const miss = [...new Set(hashes)].filter((x) => !s.files.has(x));
      return new Response(JSON.stringify({ missing: miss }), { status: 200 });
    }
    if (method === 'POST' && path === '/api/media/uploads') {
      const length = Number(h.get('upload-length'));
      const meta = new Map<string, string>(
        (h.get('upload-metadata') ?? '').split(',').map((p) => {
          const [k = '', v = ''] = p.split(' ');
          return [k, atob(v)] as const;
        }),
      );
      const id = meta.get('hash') ?? '';
      if (opts.maxFileBytes !== undefined && length > opts.maxFileBytes)
        return reply(413, {}, 'file_too_large');
      const done = s.files.get(id);
      if (done) return reply(201, { 'Upload-Offset': String(done.length) });
      if (!s.partial.has(id)) {
        let used = 0;
        for (const f of s.files.values()) used += f.length;
        for (const p of s.partial.values()) used += p.length;
        if (opts.quotaBytes && used + length > opts.quotaBytes)
          return reply(413, {}, 'quota_exceeded');
        s.partial.set(id, { length, mime: meta.get('type') ?? '', data: new Uint8Array(0) });
      }
      return reply(201, { Location: `/api/media/uploads/${id}` });
    }
    if (method === 'HEAD' && hash) {
      const f = s.files.get(hash);
      if (f)
        return reply(200, { 'Upload-Offset': String(f.length), 'Upload-Length': String(f.length) });
      const p = s.partial.get(hash);
      if (!p) return reply(404);
      return reply(200, {
        'Upload-Offset': String(p.data.length),
        'Upload-Length': String(p.length),
      });
    }
    if (method === 'PATCH' && hash) {
      const p = s.partial.get(hash);
      if (!p) return reply(404, {}, 'not_found');
      const offset = Number(h.get('upload-offset'));
      entry.offset = offset;
      if (offset !== p.data.length)
        return reply(409, { 'Upload-Offset': String(p.data.length) }, 'offset_mismatch');
      const body = init.body as Uint8Array;
      entry.bytes = body.length;
      const cut = opts.abortPatch?.({ hash, offset, length: body.length });
      const kept = cut === undefined ? body : body.subarray(0, cut);
      const next = new Uint8Array(p.data.length + kept.length);
      next.set(p.data);
      next.set(kept, p.data.length);
      p.data = next;
      if (cut !== undefined) throw new TypeError('connection dropped');
      if (next.length < p.length) return reply(204, { 'Upload-Offset': String(next.length) });
      s.partial.delete(hash);
      if ((await sha256Hex(next)) !== hash) return reply(460, {}, 'hash_mismatch');
      s.files.set(hash, next);
      return reply(204, { 'Upload-Offset': String(next.length) });
    }
    if (method === 'GET' && hash) {
      const f = s.files.get(hash);
      if (!f) return reply(404, {}, 'not_found');
      return new Response(f as BufferSource, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    return reply(404, {}, 'not_found');
  };
  s.fetch = handler;
  return s;
}
