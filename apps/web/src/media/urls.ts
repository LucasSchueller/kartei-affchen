import { useEffect, useMemo, useState } from 'react';
import type { BlobLike, KarteiStore } from '@kartei/core';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { ensureWithTimeout, getMediaEnsure, subscribeMediaEnsure } from './ensure';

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
 * Loads object URLs for media ids. `resolve` is synchronous (for `RenderOptions.resolveMedia`).
 * A blob that is not stored locally is fetched from the server if sync is active (ADR 0018
 * section 6): `loading` ids are being fetched, `missing` ids are not available (404, offline or
 * no sync). Shown as placeholders, never as an error state; the image replaces the placeholder
 * as soon as the blob arrives.
 */
export function useMediaUrls(ids: readonly string[]): {
  resolve: (id: string) => string | undefined;
  missing: ReadonlySet<string>;
  fetching: ReadonlySet<string>;
  /** True while a blob is looked up or fetched. */
  loading: boolean;
  /** True if sync is active, so a missing image reads "not available yet" instead of "missing". */
  canFetch: boolean;
} {
  const store = useStore();
  const cache = useMemo(() => mediaUrlCacheFor(store), [store]);
  const key = ids.join('\n');
  const [tick, setTick] = useState(0);
  const [registryVersion, setRegistryVersion] = useState(0);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [fetching, setFetching] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => subscribeMediaEnsure(() => setRegistryVersion((n) => n + 1)), []);

  useEffect(() => {
    let active = true;
    const wanted = key ? key.split('\n') : [];
    const ensure = getMediaEnsure(store);
    const mark = (id: string, on: boolean, set: typeof setMissing): void => {
      if (!active) return;
      set((m) => {
        if (m.has(id) === on) return m;
        const next = new Set(m);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    };
    const shown = (url: string | undefined, id: string): boolean => {
      if (url === undefined) return false;
      mark(id, false, setMissing);
      mark(id, false, setFetching);
      if (active) setTick((n) => n + 1);
      return true;
    };
    const load = async (id: string): Promise<void> => {
      try {
        if (shown(await cache.get(id), id)) return;
        if (ensure) {
          mark(id, true, setFetching);
          const result = await ensureWithTimeout(ensure, id);
          if (result === 'ok' && shown(await cache.get(id), id)) return;
        }
      } catch (e: unknown) {
        logger.warn('media load failed', { err: e });
      }
      mark(id, false, setFetching);
      mark(id, true, setMissing);
    };
    for (const id of wanted) {
      if (cache.peek(id) === undefined) void load(id);
    }
    return () => {
      active = false;
    };
  }, [cache, store, key, registryVersion]);

  // A new `resolve` identity tells memoized renderers that more URLs are available.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolve = useMemo(() => (id: string) => cache.peek(id), [cache, tick]);
  const wanted = key ? key.split('\n') : [];
  return {
    resolve,
    missing,
    fetching,
    loading: wanted.some((id) => cache.peek(id) === undefined && !missing.has(id)),
    canFetch: getMediaEnsure(store) !== undefined,
  };
}
