import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore } from '@kartei/storage-dexie';

const StoreContext = createContext<KarteiStore | null>(null);

export interface StoreProviderProps {
  /** Ready-made store (tests); otherwise the local Dexie database is opened. */
  store?: KarteiStore;
  /** Another tab upgraded or blocks the database: the app should ask for a reload. */
  onVersionChange?: () => void;
  children: ReactNode;
}

export function StoreProvider({ store: given, onVersionChange, children }: StoreProviderProps) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState<KarteiStore | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (given) return;
    setFailed(false);
    let cancelled = false;
    let current: KarteiStore | null = null;
    openDexieStore(onVersionChange ? { onVersionChange } : {}).then(
      (store) => {
        if (cancelled) store.close();
        else {
          current = store;
          setOpened(store);
        }
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      current?.close();
      setOpened(null);
    };
  }, [given, onVersionChange, attempt]);

  const store = given ?? opened;
  if (failed) {
    return (
      <div role="alert" className="flex items-center gap-3">
        <span>{t('store.error')}</span>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="rounded border border-stone-400 px-3 py-1"
        >
          {t('store.retry')}
        </button>
      </div>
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
