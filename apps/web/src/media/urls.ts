import { useEffect, useMemo, useState } from 'react';
import type { BlobLike, KarteiStore } from '@kartei/core';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';

export interface MediaUrlCache {
  /** Object URL for the media id (created on first use); `undefined` if there is no blob. */
  get: (id: string) => Promise<string | undefined>;
  /** URL if already cached (marks it as recently used), without loading. */
  peek: (id: string) => string | undefined;
  /** Revokes all URLs. */
  clear: () => void;
}

/** LRU limit from ADR 0010 section 8. */
export const MEDIA_URL_CAPACITY = 100;

/** LRU cache of object URLs; evicted and cleared entries are revoked (no leak). */
export function createMediaUrlCache(o: {
  capacity: number;
  getBlob: (id: string) => Promise<BlobLike | Blob | undefined>;
  create?: (b: Blob) => string;
  revoke?: (url: string) => void;
}): MediaUrlCache {
  const create = o.create ?? ((b: Blob) => URL.createObjectURL(b));
  const revoke = o.revoke ?? ((url: string) => URL.revokeObjectURL(url));
  // Map keeps insertion order: the first key is the least recently used.
  const urls = new Map<string, string>();
  const pending = new Map<string, Promise<string | undefined>>();
  let generation = 0;

  const touch = (id: string, url: string): void => {
    urls.delete(id);
    urls.set(id, url);
  };

  return {
    peek(id) {
      const url = urls.get(id);
      if (url !== undefined) touch(id, url);
      return url;
    },
    get(id) {
      const hit = urls.get(id);
      if (hit !== undefined) {
        touch(id, hit);
        return Promise.resolve(hit);
      }
      const running = pending.get(id);
      if (running) return running;
      const started = generation;
      const load = (async (): Promise<string | undefined> => {
        try {
          const blob = await o.getBlob(id);
          if (!blob || started !== generation) return undefined;
          const url = create(blob as Blob);
          urls.set(id, url);
          while (urls.size > o.capacity) {
            const oldest = urls.keys().next();
            if (oldest.done) break;
            const old = urls.get(oldest.value);
            urls.delete(oldest.value);
            if (old !== undefined) revoke(old);
          }
          return url;
        } finally {
          if (started === generation) pending.delete(id);
        }
      })();
      pending.set(id, load);
      return load;
    },
    clear() {
      generation += 1;
      for (const url of urls.values()) revoke(url);
      urls.clear();
      pending.clear();
    },
  };
}

const caches = new WeakMap<KarteiStore, MediaUrlCache>();

/** One cache per store; released when the page goes away. */
export function mediaUrlCacheFor(store: KarteiStore): MediaUrlCache {
  let cache = caches.get(store);
  if (!cache) {
    const own = createMediaUrlCache({
      capacity: MEDIA_URL_CAPACITY,
      getBlob: (id) => store.media.getBlob(id),
    });
    cache = own;
    caches.set(store, own);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => own.clear(), { once: true });
    }
  }
  return cache;
}

/**
 * Loads object URLs for media ids. `resolve` is synchronous (for `RenderOptions.resolveMedia`),
 * `missing` holds ids without a blob (shown as "Bild fehlt", never an error state).
 */
export function useMediaUrls(ids: readonly string[]): {
  resolve: (id: string) => string | undefined;
  missing: ReadonlySet<string>;
  loading: boolean;
} {
  const store = useStore();
  const cache = useMemo(() => mediaUrlCacheFor(store), [store]);
  const key = ids.join('\n');
  const [tick, setTick] = useState(0);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let active = true;
    const wanted = key ? key.split('\n') : [];
    const markMissing = (id: string): void => {
      if (active) setMissing((m) => (m.has(id) ? m : new Set(m).add(id)));
    };
    for (const id of wanted) {
      if (cache.peek(id) !== undefined) continue;
      cache.get(id).then(
        (url) => {
          if (url === undefined) markMissing(id);
          else if (active) setTick((n) => n + 1);
        },
        (e: unknown) => {
          logger.warn('media load failed', { err: e });
          markMissing(id);
        },
      );
    }
    return () => {
      active = false;
    };
  }, [cache, key]);

  // A new `resolve` identity tells memoized renderers that more URLs are available.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolve = useMemo(() => (id: string) => cache.peek(id), [cache, tick]);
  const wanted = key ? key.split('\n') : [];
  return {
    resolve,
    missing,
    loading: wanted.some((id) => cache.peek(id) === undefined && !missing.has(id)),
  };
}
