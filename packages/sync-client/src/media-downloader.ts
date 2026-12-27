import type { Id, MediaRepository } from '@kartei/core';
import { errorCode, withAccountHeader, type MediaClientOptions } from './media-uploader.js';

const PREFETCH_LIMIT = 10_000;
/** So many images in a row the server could not deliver: the server is ill, not the image. */
const MAX_FAILURES_IN_A_ROW = 3;

export type EnsureResult = 'ok' | 'not_on_server' | 'offline';

export interface MediaDownloader {
  /** Fetches a missing blob; concurrent calls for the same id share one request. */
  ensure(id: Id): Promise<EnsureResult>;
  /** Loads all missing blobs one after the other (ADR 0018 section 6, offline available). */
  prefetchAll(signal?: AbortSignal): Promise<{
    loaded: number;
    pending: number;
    /** Set if the server refused the account header (401, 409 accountMismatch): nothing more loaded. */
    stopped?: 'unauthorized';
  }>;
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Downloads blobs by `GET /api/media/<hash>`, verifies the hash and stores them. */
export function createMediaDownloader(
  o: MediaClientOptions & {
    repo: Pick<MediaRepository, 'get' | 'putBlob' | 'listMissingBlobs'>;
  },
): MediaDownloader {
  /**
   * `account_changed`: the session is gone or belongs to another account (401, 409).
   * `failed`: this one image could not be delivered (5xx, damaged bytes).
   */
  type Raw = EnsureResult | 'account_changed' | 'failed';
  const inFlight = new Map<Id, Promise<Raw>>();

  async function load(id: Id): Promise<Raw> {
    const media = await o.repo.get(id);
    if (!media) return 'not_on_server';
    let res: Response;
    try {
      res = await o.fetch(
        `${o.baseUrl}/api/media/${media.hash}`,
        withAccountHeader(o.accountId, { method: 'GET' }),
      );
    } catch {
      return 'offline';
    }
    if (res.status === 409 && (await errorCode(res.clone())) === 'accountMismatch')
      return 'account_changed';
    if (res.status === 401) return 'account_changed';
    if (res.status === 404) return 'not_on_server';
    if (!res.ok) return 'failed';
    let bytes: ArrayBuffer;
    try {
      bytes = await res.arrayBuffer();
    } catch {
      return 'offline';
    }
    if ((await sha256Hex(bytes)) !== media.hash) return 'failed';
    const type = res.headers.get('Content-Type') ?? media.mime;
    await o.repo.putBlob(id, media.hash, new Blob([bytes], { type }));
    return 'ok';
  }

  const ensureRaw = (id: Id): Promise<Raw> => {
    const running = inFlight.get(id);
    if (running) return running;
    const p = load(id).finally(() => inFlight.delete(id));
    inFlight.set(id, p);
    return p;
  };
  const ensure = async (id: Id): Promise<EnsureResult> => {
    const r = await ensureRaw(id);
    return r === 'account_changed' || r === 'failed' ? 'offline' : r;
  };

  return {
    ensure,
    async prefetchAll(signal) {
      const todo = await o.repo.listMissingBlobs(PREFETCH_LIMIT);
      let loaded = 0;
      let failed = 0;
      for (const m of todo) {
        if (signal?.aborted) break;
        const r = await ensureRaw(m.id);
        failed = r === 'failed' ? failed + 1 : 0;
        if (r === 'ok') loaded += 1;
        // Another account is bound on the server: every further request would fail the same way.
        else if (r === 'account_changed')
          return { loaded, pending: todo.length - loaded, stopped: 'unauthorized' };
        // A dead network will not get better for the next file.
        else if (r === 'offline' || failed >= MAX_FAILURES_IN_A_ROW) break;
      }
      return { loaded, pending: todo.length - loaded };
    },
  };
}
