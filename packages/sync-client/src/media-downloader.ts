import type { Id, MediaRepository } from '@kartei/core';
import { errorCode, withAccountHeader, type MediaClientOptions } from './media-uploader.js';

const PREFETCH_LIMIT = 10_000;

export type EnsureResult = 'ok' | 'not_on_server' | 'offline';

export interface MediaDownloader {
  /** Fetches a missing blob; concurrent calls for the same id share one request. */
  ensure(id: Id): Promise<EnsureResult>;
  /** Loads all missing blobs one after the other (ADR 0018 section 6, offline available). */
  prefetchAll(signal?: AbortSignal): Promise<{
    loaded: number;
    pending: number;
    /** Set if the server refused the account header (409 accountMismatch): nothing more loaded. */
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
  /** `account_changed`: the server says the session belongs to another account (409). */
  type Raw = EnsureResult | 'account_changed';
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
    if (res.status === 404) return 'not_on_server';
    if (!res.ok) return 'offline';
    let bytes: ArrayBuffer;
    try {
      bytes = await res.arrayBuffer();
    } catch {
      return 'offline';
    }
    if ((await sha256Hex(bytes)) !== media.hash) return 'offline';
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
    return r === 'account_changed' ? 'offline' : r;
  };

  return {
    ensure,
    async prefetchAll(signal) {
      const todo = await o.repo.listMissingBlobs(PREFETCH_LIMIT);
      let loaded = 0;
      for (const m of todo) {
        if (signal?.aborted) break;
        const r = await ensureRaw(m.id);
        if (r === 'ok') loaded += 1;
        // Another account is bound on the server: every further request would fail the same way.
        else if (r === 'account_changed')
          return { loaded, pending: todo.length - loaded, stopped: 'unauthorized' };
        // A dead network will not get better for the next file.
        else if (r === 'offline') break;
      }
      return { loaded, pending: todo.length - loaded };
    },
  };
}
