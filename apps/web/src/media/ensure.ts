import type { KarteiStore } from '@kartei/core';

/** Result of fetching a missing blob from the server (see `MediaDownloader.ensure`). */
export type EnsureResult = 'ok' | 'not_on_server' | 'offline';
export type EnsureMedia = (id: string) => Promise<EnsureResult>;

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
