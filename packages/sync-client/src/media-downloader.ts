import type { Id, MediaRepository } from '@kartei/core';
import { withAccountHeader, type MediaClientOptions } from './media-uploader.js';

const PREFETCH_LIMIT = 10_000;

export type EnsureResult = 'ok' | 'not_on_server' | 'offline';

export interface MediaDownloader {
  /** Fetches a missing blob; concurrent calls for the same id share one request. */
  ensure(id: Id): Promise<EnsureResult>;
  /** Loads all missing blobs one after the other (ADR 0018 section 6, offline available). */
  prefetchAll(signal?: AbortSignal): Promise<{ loaded: number; pending: number }>;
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
  const inFlight = new Map<Id, Promise<EnsureResult>>();

  async function load(id: Id): Promise<EnsureResult> {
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

  const ensure = (id: Id): Promise<EnsureResult> => {
    const running = inFlight.get(id);
    if (running) return running;
    const p = load(id).finally(() => inFlight.delete(id));
    inFlight.set(id, p);
    return p;
  };

  return {
    ensure,
    async prefetchAll(signal) {
      const todo = await o.repo.listMissingBlobs(PREFETCH_LIMIT);
      let loaded = 0;
      for (const m of todo) {
        if (signal?.aborted) break;
        const r = await ensure(m.id);
        if (r === 'ok') loaded += 1;
        // A dead network will not get better for the next file.
        else if (r === 'offline') break;
      }
      return { loaded, pending: todo.length - loaded };
    },
  };
}
