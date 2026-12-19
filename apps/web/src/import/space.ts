/** The part of `navigator.storage` the import uses; injectable for tests. */
export interface StorageEnv {
  estimate?(): Promise<{ quota?: number; usage?: number }>;
  persist?(): Promise<boolean>;
}

/** `navigator.storage` where it exists (windows and workers), else an empty environment. */
export function browserStorageEnv(): StorageEnv {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  return storage
    ? {
        estimate: () => storage.estimate(),
        ...(typeof storage.persist === 'function' ? { persist: () => storage.persist() } : {}),
      }
    : {};
}

/** Free space as the browser reports it; null if it does not say. */
export async function availableBytes(env: StorageEnv): Promise<number | null> {
  if (!env.estimate) return null;
  try {
    const { quota, usage } = await env.estimate();
    return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
  } catch {
    // estimate() is advisory; a browser that fails here is treated like one without it
    return null;
  }
}

/**
 * Bytes the import needs at most: stored images are never larger than the originals in the
 * file, notes and logs are small against them. The file size is a plain upper bound.
 */
export function neededBytes(fileSize: number): number {
  return fileSize;
}

/** Asks for durable storage; the answer only matters for the settings page, never for the run. */
export async function requestPersistence(env: StorageEnv): Promise<boolean> {
  if (!env.persist) return false;
  try {
    return await env.persist();
  } catch {
    // Safari and private windows may refuse; the import continues without the guarantee
    return false;
  }
}
