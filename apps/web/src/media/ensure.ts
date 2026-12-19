import type { KarteiStore } from '@kartei/core';

/** Result of fetching a missing blob from the server (see `MediaDownloader.ensure`). */
export type EnsureResult = 'ok' | 'not_on_server' | 'offline';
export type EnsureMedia = (id: string) => Promise<EnsureResult>;

/** A blob fetch that takes longer shows "not available" and is tried again on the next ensure. */
export const MEDIA_FETCH_TIMEOUT_MS = 20_000;

/** Like `ensure`, but gives up after `ms` with `offline` (the fetch itself is cut off elsewhere). */
export function ensureWithTimeout(
  ensure: EnsureMedia,
  id: string,
  ms = MEDIA_FETCH_TIMEOUT_MS,
): Promise<EnsureResult> {
  return new Promise<EnsureResult>((resolve, reject) => {
    const timer = setTimeout(() => resolve('offline'), ms);
    ensure(id).then(
      (r) => {
        clearTimeout(timer);
        resolve(r);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

const ensures = new WeakMap<KarteiStore, EnsureMedia>();
const listeners = new Set<() => void>();

/**
 * Registry of the "fetch a missing blob" function per store. The sync provider registers it
 * while a user is signed in; without it (signed out, accounts off) a missing blob stays missing.
 */
export function setMediaEnsure(store: KarteiStore, ensure: EnsureMedia | null): void {
  if (ensure) ensures.set(store, ensure);
  else ensures.delete(store);
  for (const l of [...listeners]) l();
}

export function getMediaEnsure(store: KarteiStore): EnsureMedia | undefined {
  return ensures.get(store);
}

export function subscribeMediaEnsure(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
