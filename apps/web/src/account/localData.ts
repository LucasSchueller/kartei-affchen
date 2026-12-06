import type { KarteiStore } from '@kartei/core';
import { logger } from '../errors/logger';
import { DB_NAME } from '@kartei/storage-dexie';

/** Replaceable in tests: a real reload would leave the page under test. */
export const localDataHooks = {
  reload: (): void => window.location.assign('/'),
};

const CHANNEL = 'kartei-local-wipe';
type WipeMessage = 'wipe' | 'done';

/** Channels also deliver to other instances in the same page: messages carry the sender. */
const TAB_ID = Math.random().toString(36).slice(2);

function announce(message: WipeMessage): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ type: message, from: TAB_ID });
  channel.close();
}

/**
 * Other tabs of the app: on "wipe" they close their database connection (so the delete is not
 * blocked and nothing is written back meanwhile), on "done" they reload onto the empty database.
 */
export function listenForWipe(store: KarteiStore): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data as { type?: unknown; from?: unknown } | null;
    if (!data || data.from === TAB_ID) return;
    if (data.type === 'wipe') store.close();
    else if (data.type === 'done') localDataHooks.reload();
  };
  return () => channel.close();
}

export interface DeleteLocalOptions {
  factory?: IDBFactory;
  /** Another connection keeps the database open; the delete continues once it lets go. */
  onBlocked?: () => void;
}

/**
 * Deletes the whole local database of this device (decks, cards, media, logs).
 * Only called after the server confirmed the account deletion and the user ticked
 * "Auch hier löschen". Own store and other tabs are closed first, otherwise the delete stays blocked.
 */
export function deleteLocalData(store: KarteiStore, o: DeleteLocalOptions = {}): Promise<void> {
  announce('wipe');
  store.close();
  const factory = o.factory ?? indexedDB;
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(DB_NAME);
    request.onblocked = () => o.onBlocked?.();
    request.onsuccess = () => {
      announce('done');
      resolve();
    };
    request.onerror = () => {
      announce('done'); // the other tabs reopen the untouched database
      reject(request.error ?? new Error('deleting the local database failed'));
    };
  });
}

/** Removes the remaining device-local account traces after the local data is gone. */
export function clearAccountTraces(): void {
  try {
    localStorage.removeItem('kartei.accountsKnown');
    localStorage.removeItem('kartei.account');
  } catch (e) {
    logger.warn('account traces not removed', { err: e });
  }
}
