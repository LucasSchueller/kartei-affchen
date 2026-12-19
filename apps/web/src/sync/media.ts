import type { KarteiStore } from '@kartei/core';
import {
  createMediaDownloader,
  createMediaUploader,
  mediaUploadQueueFromRepo,
  type MediaDownloader,
  type SyncEngineDeps,
} from '@kartei/sync-client';
import { logger } from '../errors/logger';
import type { MediaIssue } from './context';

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
  onIssue: (issue: MediaIssue | null) => void;
  fetchFn?: typeof fetch;
}): WebMedia {
  const fetchFn: typeof fetch =
    o.fetchFn ?? ((input, init) => fetch(input, { ...init, credentials: 'same-origin' }));
  const common = { baseUrl: '', fetch: fetchFn };
  const uploader = createMediaUploader({
    ...common,
    queue: mediaUploadQueueFromRepo(o.store.media),
  });
  const downloader = createMediaDownloader({ ...common, repo: o.store.media });
  return {
    downloader,
    hooks: {
      afterPush: async () => {
        const r = await uploader.run();
        if (r.stopped === 'quota_exceeded') o.onIssue('quota');
        else if (r.stopped === 'unauthorized') o.onIssue('unauthorized');
        else if (r.failed > 0) o.onIssue('failed');
        else o.onIssue(null);
      },
      afterPull: async () => {
        // Prefetch problems are not upload problems: offline learning just falls back to `ensure`.
        try {
          await downloader.prefetchAll();
        } catch (e) {
          logger.warn('media prefetch failed', { err: e });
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
