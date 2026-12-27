import { isKarteiError, type KarteiStore } from '@kartei/core';
import {
  createMediaDownloader,
  createMediaUploader,
  mediaUploadQueueFromRepo,
  type MediaDownloader,
  type SyncEngineDeps,
} from '@kartei/sync-client';
import { logger } from '../errors/logger';
import { MEDIA_FETCH_TIMEOUT_MS } from '../media/ensure';
import { limitedFetch } from '../net/limitedFetch';
import { serverFetch } from '../platform/serverFetch';
import type { MediaIssue } from './context';

/** One chunk of 5 MiB must fit through a slow uplink; a cut upload resumes where it stopped. */
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
/** A download may be slow (it cannot resume), but not stand still. */
const DOWNLOAD_IDLE_MS = 30_000;

export interface WebMedia {
  hooks: NonNullable<SyncEngineDeps['media']>;
  downloader: MediaDownloader;
}

/**
 * Media sync for the web app (ADR 0018 sections 6, 9 step 8): same-origin base URL with the
 * session cookie. Upload runs after the data push, prefetch of all blobs after the pull so
 * every device can learn offline. Problems are reported through `onIssue`, never thrown.
 */
export function createWebMedia(o: {
  store: KarteiStore;
  /** Signed-in user id, sent as `X-Sync-Account` with every media request. */
  accountId: string;
  onIssue: (issue: MediaIssue | null) => void;
  fetchFn?: typeof fetch;
}): WebMedia {
  const fetchFn: typeof fetch =
    o.fetchFn ??
    ((input, init) => serverFetch(input as string, { ...init, credentials: 'same-origin' }));
  // A hung download must not block the image placeholder or share its request with the next
  // `ensure`: the fetch itself is cut off after the timeout (ADR 0018 section 6).
  const timedFetch = limitedFetch(
    { headersMs: MEDIA_FETCH_TIMEOUT_MS, idleMs: DOWNLOAD_IDLE_MS },
    fetchFn,
  );
  const common = { baseUrl: '', accountId: o.accountId };
  const uploader = createMediaUploader({
    ...common,
    fetch: limitedFetch({ totalMs: UPLOAD_TIMEOUT_MS }, fetchFn),
    queue: mediaUploadQueueFromRepo(o.store.media),
  });
  const downloader = createMediaDownloader({ ...common, fetch: timedFetch, repo: o.store.media });
  return {
    downloader,
    hooks: {
      afterPush: async (signal) => {
        const r = await uploader.run(signal);
        if (r.stopped === 'quota_exceeded') o.onIssue('quota');
        else if (r.stopped === 'unauthorized') o.onIssue('unauthorized');
        else if (r.failed > 0) o.onIssue('failed');
        else o.onIssue(null);
      },
      afterPull: async (signal) => {
        // Prefetch problems are not upload problems: offline learning just falls back to `ensure`.
        try {
          await downloader.prefetchAll(signal);
        } catch (e) {
          logger.warn('media prefetch failed', { err: e });
          if (isKarteiError(e) && e.code === 'storage_quota') o.onIssue('deviceFull');
        }
      },
      onError: (e) => {
        logger.warn('media sync failed', { err: e });
        o.onIssue('failed');
      },
    },
  };
}

/** Asks the browser not to evict our data under storage pressure; once per page, best effort. */
let persistAsked = false;
export function requestPersistentStorage(): void {
  if (persistAsked) return;
  persistAsked = true;
  const persist = navigator.storage?.persist?.bind(navigator.storage);
  if (!persist) return;
  persist().catch((e: unknown) => logger.warn('storage persist failed', { err: e }));
}
