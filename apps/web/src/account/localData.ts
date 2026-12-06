import type { KarteiStore } from '@kartei/core';
import { DB_NAME } from '@kartei/storage-dexie';

/** Replaceable in tests: a real reload would leave the page under test. */
export const localDataHooks = {
  reload: (): void => window.location.assign('/'),
};

/**
 * Deletes the whole local database of this device (decks, cards, media, logs).
 * Only called after the server confirmed the account deletion and the user ticked
 * "Auch hier löschen". The store is closed first, otherwise the delete would stay blocked.
 */
export function deleteLocalData(
  store: KarteiStore,
  factory: IDBFactory = indexedDB,
): Promise<void> {
  store.close();
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error ?? new Error('deleting the local database failed'));
    // `onblocked` is not an end: the delete completes once the other tab lets go.
  });
}
