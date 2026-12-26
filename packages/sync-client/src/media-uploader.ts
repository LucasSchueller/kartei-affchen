import { SYNC_ACCOUNT_HEADER } from '@kartei/sync-protocol';
import type { BlobLike, Id, MediaRepository, MediaUploadError } from '@kartei/core';

/** Chunk size of PATCH requests (ADR 0018 section 4: 5 MiB, the proxy allows 16 MB). */
export const MEDIA_CHUNK_SIZE = 5 * 1024 * 1024;
const MAX_MISSING_BATCH = 1000;
const MAX_RESUMES_PER_RUN = 3;
const TUS = '1.0.0';
const TUS_CONTENT_TYPE = 'application/offset+octet-stream';
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_CAP_MS = 5 * 60_000;
const DAY_MS = 24 * 3_600_000;

/** A blob that can be read in pieces; `Blob` satisfies it (ADR 0018 section 6). */
export interface SliceableBlob {
  readonly size: number;
  readonly type: string;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export type { MediaUploadError };

/** Port of the upload queue (ADR 0018 section 6); see {@link mediaUploadQueueFromRepo}. */
export interface MediaUploadQueue {
  due(now: number, limit: number): Promise<Array<{ hash: string; mediaId: Id }>>;
  open(hash: string): Promise<SliceableBlob | undefined>;
  markDone(hashes: string[]): Promise<void>;
  markRetry(hash: string, nextAttemptAt: number, error: string): Promise<void>;
  markFailed(hash: string, error: MediaUploadError): Promise<void>;
  /** Daily reconciliation, restore from device. */
  enqueueAll(): Promise<void>;
}

export interface MediaClientOptions {
  /** Origin and path prefix of the server, without trailing slash; may be empty (same origin). */
  baseUrl: string;
  fetch: typeof fetch;
  /** User id sent as `X-Sync-Account` with every request (ADR 0018 section 2). */
  accountId: string;
  chunkSize?: number;
  now?: () => number;
  random?: () => number;
}

export interface MediaUploadResult {
  uploaded: number;
  skipped: number;
  failed: number;
  retryLater: number;
  /** Why the run ended early, if it did. */
  stopped?: 'unauthorized' | 'quota_exceeded' | 'aborted';
}

export interface MediaUploader {
  run(signal?: AbortSignal): Promise<MediaUploadResult>;
}

/** Adds the account header (ADR 0017 section 10) to a request. */
export function withAccountHeader(accountId: string, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.set(SYNC_ACCOUNT_HEADER, accountId);
  return { ...init, headers };
}

/** Adapts a {@link MediaRepository}; blobs without `slice` are read whole (only in tests). */
export function mediaUploadQueueFromRepo(
  repo: Pick<
    MediaRepository,
    | 'getBlob'
    | 'listDueUploads'
    | 'markUploaded'
    | 'markUploadRetry'
    | 'markUploadFailed'
    | 'enqueueAllUploads'
  >,
): MediaUploadQueue {
  const ids = new Map<string, Id>();
  return {
    async due(now, limit) {
      const rows = await repo.listDueUploads(now, limit);
      for (const r of rows) ids.set(r.hash, r.mediaId);
      return rows;
    },
    async open(hash) {
      const id = ids.get(hash);
      const blob = id === undefined ? undefined : await repo.getBlob(id);
      return blob === undefined ? undefined : toSliceable(blob);
    },
    markDone: (hashes) => repo.markUploaded(hashes),
    markRetry: (hash, at, error) => repo.markUploadRetry(hash, at, error),
    markFailed: (hash, error) => repo.markUploadFailed(hash, error),
    enqueueAll: () => repo.enqueueAllUploads(),
  };
}

function toSliceable(blob: BlobLike): SliceableBlob {
  const b = blob as BlobLike & Partial<SliceableBlob>;
  if (typeof b.slice === 'function') return b as SliceableBlob;
  return {
    size: blob.size,
    type: blob.type,
    slice: (start, end) => ({
      arrayBuffer: async () => (await blob.arrayBuffer()).slice(start, end),
    }),
  };
}

type Outcome =
  | { kind: 'done' }
  | { kind: 'retry'; error: string }
  | { kind: 'failed'; error: MediaUploadError }
  | { kind: 'stop'; reason: 'unauthorized' | 'quota_exceeded' | 'aborted' };

class Transient extends Error {}
/** The server says the session belongs to another account than this client expects. */
class AccountChanged extends Error {}

/** `Upload-Offset` of an answer, `null` if missing or unreadable (`Number(null)` would be 0). */
const offsetOf = (res: Response): number | null => {
  const raw = res.headers.get('Upload-Offset');
  return raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : null;
};

const b64 = (s: string): string => btoa(s);

export async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Uploads queued blobs one at a time with tus 1.0.0 (ADR 0018 section 6): `missing` first, then
 * `POST` creation, `HEAD` for the offset, `PATCH` per chunk. Never holds more than one chunk.
 */
export function createMediaUploader(
  o: MediaClientOptions & { queue: MediaUploadQueue },
): MediaUploader {
  const chunkSize = o.chunkSize ?? MEDIA_CHUNK_SIZE;
  const now = o.now ?? Date.now;
  const random = o.random ?? Math.random;
  const failures = new Map<string, number>();
  const url = (p: string): string => `${o.baseUrl}${p}`;
  let lastFullReconcile: number | undefined;

  const send = async (
    input: string,
    init: RequestInit,
    signal: AbortSignal | undefined,
  ): Promise<Response> => {
    let res: Response;
    try {
      res = await o.fetch(
        input,
        withAccountHeader(o.accountId, signal ? { ...init, signal } : init),
      );
    } catch {
      throw new Transient('network');
    }
    if (res.status === 409 && (await errorCode(res.clone())) === 'accountMismatch')
      throw new AccountChanged();
    return res;
  };

  async function head(
    hash: string,
    signal: AbortSignal | undefined,
  ): Promise<{ offset: number } | 'gone' | 'unauthorized'> {
    const res = await send(
      url(`/api/media/uploads/${hash}`),
      { method: 'HEAD', headers: { 'Tus-Resumable': TUS } },
      signal,
    );
    if (res.status === 401) return 'unauthorized';
    if (res.status === 404) return 'gone';
    const offset = offsetOf(res);
    if (!res.ok || offset === null) throw new Transient(`head ${res.status}`);
    return { offset };
  }

  /** A blob the device cannot read right now must not stop the images after it. */
  const readSlice = (blob: SliceableBlob, start: number, end: number): Promise<ArrayBuffer> =>
    blob
      .slice(start, end)
      .arrayBuffer()
      .catch(() => {
        throw new Transient('blob_unreadable');
      });

  async function transfer(
    hash: string,
    blob: SliceableBlob,
    signal: AbortSignal | undefined,
  ): Promise<Outcome> {
    let resumes = 0;
    let created = false;
    for (;;) {
      if (signal?.aborted) return { kind: 'stop', reason: 'aborted' };
      try {
        if (!created) {
          const res = await send(
            url('/api/media/uploads'),
            {
              method: 'POST',
              headers: {
                'Tus-Resumable': TUS,
                'Upload-Length': String(blob.size),
                'Upload-Metadata': `hash ${b64(hash)},type ${b64(blob.type)}`,
              },
            },
            signal,
          );
          if (res.status === 401) return { kind: 'stop', reason: 'unauthorized' };
          if (res.status === 201) {
            const done = offsetOf(res);
            if (done !== null && done >= blob.size) return { kind: 'done' };
            created = true;
          } else {
            const code = await errorCode(res);
            if (res.status === 413 && code === 'quota_exceeded')
              return { kind: 'failed', error: 'quota_exceeded' };
            if (res.status === 413) return { kind: 'failed', error: 'file_too_large' };
            if (res.status === 415) return { kind: 'failed', error: 'unsupported_media_type' };
            throw new Transient(code ?? `post ${res.status}`);
          }
        }
        const h = await head(hash, signal);
        if (h === 'unauthorized') return { kind: 'stop', reason: 'unauthorized' };
        if (h === 'gone') {
          created = false;
          throw new Transient('upload_gone');
        }
        let offset = h.offset;
        while (offset < blob.size) {
          if (signal?.aborted) return { kind: 'stop', reason: 'aborted' };
          const end = Math.min(offset + chunkSize, blob.size);
          const body = new Uint8Array(await readSlice(blob, offset, end));
          const res = await send(
            url(`/api/media/uploads/${hash}`),
            {
              method: 'PATCH',
              headers: {
                'Tus-Resumable': TUS,
                'Upload-Offset': String(offset),
                'Content-Type': TUS_CONTENT_TYPE,
              },
              body,
            },
            signal,
          );
          if (res.status === 204) {
            const next = offsetOf(res);
            if (next === null || next <= offset) throw new Transient('bad_offset');
            offset = next;
            continue;
          }
          if (res.status === 401) return { kind: 'stop', reason: 'unauthorized' };
          if (res.status === 460) return { kind: 'failed', error: 'hash_mismatch' };
          if (res.status === 415) return { kind: 'failed', error: 'unsupported_media_type' };
          throw new Transient(`patch ${res.status}`);
        }
        return { kind: 'done' };
      } catch (e) {
        if (e instanceof AccountChanged) return { kind: 'stop', reason: 'unauthorized' };
        if (!(e instanceof Transient)) throw e;
        // After any error the HEAD at the top of the next round tells where to continue.
        resumes += 1;
        if (resumes > MAX_RESUMES_PER_RUN) return { kind: 'retry', error: e.message };
      }
    }
  }

  const nextAttempt = (hash: string): number => {
    const n = failures.get(hash) ?? 0;
    failures.set(hash, n + 1);
    const delay = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.min(n, 20));
    return now() + Math.floor(delay * (0.5 + random() / 2));
  };

  return {
    async run(signal) {
      const result: MediaUploadResult = { uploaded: 0, skipped: 0, failed: 0, retryLater: 0 };
      if (lastFullReconcile === undefined || now() - lastFullReconcile >= DAY_MS) {
        await o.queue.enqueueAll();
        lastFullReconcile = now();
      }
      const due = await o.queue.due(now(), MAX_MISSING_BATCH);
      if (due.length === 0) return result;

      let missing: Set<string>;
      try {
        const res = await send(
          url('/api/media/missing'),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hashes: due.map((d) => d.hash) }),
          },
          signal,
        );
        if (res.status === 401) return { ...result, stopped: 'unauthorized' };
        if (!res.ok) throw new Transient(`missing ${res.status}`);
        // Anything but a list would mark every image as uploaded.
        const list = await res.json().then(
          (b: unknown) => (b as { missing?: unknown } | null)?.missing,
          () => undefined,
        );
        if (!Array.isArray(list)) throw new Transient('missing_unreadable');
        missing = new Set(list as string[]);
      } catch (e) {
        if (e instanceof AccountChanged) return { ...result, stopped: 'unauthorized' };
        if (!(e instanceof Transient)) throw e;
        return { ...result, retryLater: due.length };
      }

      const present = due.filter((d) => !missing.has(d.hash)).map((d) => d.hash);
      if (present.length > 0) await o.queue.markDone(present);
      result.skipped = present.length;

      const todo = due.filter((d) => missing.has(d.hash));
      for (const [i, { hash }] of todo.entries()) {
        const blob = await o.queue.open(hash).catch(() => 'unreadable' as const);
        let outcome: Outcome;
        if (blob === undefined) outcome = { kind: 'retry', error: 'blob_missing' };
        else if (blob === 'unreadable') outcome = { kind: 'retry', error: 'blob_unreadable' };
        else outcome = await transfer(hash, blob, signal);
        switch (outcome.kind) {
          case 'done':
            failures.delete(hash);
            await o.queue.markDone([hash]);
            result.uploaded += 1;
            break;
          case 'retry':
            await o.queue.markRetry(hash, nextAttempt(hash), outcome.error);
            result.retryLater += 1;
            // Without a connection the next image fails the same way; it stays due.
            if (outcome.error === 'network') {
              result.retryLater += todo.length - i - 1;
              return result;
            }
            break;
          case 'failed':
            await o.queue.markFailed(hash, outcome.error);
            result.failed += 1;
            if (outcome.error === 'quota_exceeded') return { ...result, stopped: 'quota_exceeded' };
            break;
          case 'stop':
            return { ...result, stopped: outcome.reason };
        }
      }
      return result;
    },
  };
}
