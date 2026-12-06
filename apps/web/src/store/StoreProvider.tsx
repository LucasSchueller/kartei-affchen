import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toKarteiError, type KarteiError, type KarteiStore } from '@kartei/core';
import { openDexieStore } from '@kartei/storage-dexie';
import { ErrorPanel } from '../errors/ErrorPanel';
import { setLastError } from '../errors/lastError';
import { listenForWipe } from '../account/localData';
import { attachLogMirror, logger } from '../errors/logger';

const StoreContext = createContext<KarteiStore | null>(null);

export interface StoreProviderProps {
  /** Ready-made store (tests); otherwise the local Dexie database is opened. */
  store?: KarteiStore;
  /** Another tab upgraded or blocks the database: the app should ask for a reload. */
  onVersionChange?: () => void;
  /** Fatal storage event (`version_change`, `blocked`, ADR 0009); logged here, shown by the app. */
  onFatal?: (e: KarteiError) => void;
  children: ReactNode;
}

export function StoreProvider({
  store: given,
  onVersionChange,
  onFatal,
  children,
}: StoreProviderProps) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState<KarteiStore | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  // A ready-made store (tests, embedding) reports fatal events through its own `onFatal`.
  useEffect(() => {
    if (!given) return;
    return given.onFatal((e) => {
      logger.error('database event', { code: e.code });
      onFatal?.(e);
    });
  }, [given, onFatal]);

  // Another tab wipes the local database after an account deletion: let go of it, reload after.
  const live = given ?? opened;
  useEffect(() => (live ? listenForWipe(live) : undefined), [live]);

  useEffect(() => {
    if (given) return;
    setFailed(null);
    let cancelled = false;
    let current: KarteiStore | null = null;
    const handleFatal = (e: KarteiError): void => {
      logger.error('database event', { code: e.code });
      onFatal?.(e);
    };
    openDexieStore({ ...(onVersionChange ? { onVersionChange } : {}), onFatal: handleFatal }).then(
      (store) => {
        if (cancelled) store.close();
        else {
          current = store;
          setOpened(store);
          // the mirror needs the opened database: earlier entries are flushed now
          void attachLogMirror();
        }
      },
      (e: unknown) => {
        if (cancelled) return;
        setLastError(e);
        logger.error('opening the local database failed', { err: e, code: toKarteiError(e).code });
        setFailed(e);
      },
    );
    return () => {
      cancelled = true;
      current?.close();
      setOpened(null);
    };
  }, [given, onVersionChange, onFatal, attempt]);

  const store = given ?? opened;
  if (failed !== null) {
    return (
      <ErrorPanel error={failed} lead={t('store.error')} onRetry={() => setAttempt((n) => n + 1)} />
    );
  }
  if (!store) {
    return <p role="status">{t('store.loading')}</p>;
  }
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): KarteiStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore needs a StoreProvider');
  return store;
}
