import { useMemo, useSyncExternalStore, type DependencyList } from 'react';
import type { KarteiStore } from '@kartei/core';
import { useStore } from './StoreProvider';

export type LiveState<T> =
  { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; error: unknown };

const LOADING = { status: 'loading' } as const;

/**
 * Live query over `store.live` (ADR 0006): re-emits after relevant writes, also from other tabs.
 * `deps` lists the values the query closes over (like useMemo).
 */
export function useLive<T>(
  query: (store: KarteiStore) => Promise<T>,
  deps: DependencyList = [],
): LiveState<T> {
  const store = useStore();
  const source = useMemo(() => {
    let snapshot: LiveState<T> = LOADING;
    return {
      getSnapshot: () => snapshot,
      subscribe: (onChange: () => void) => {
        snapshot = LOADING;
        const sub = store
          .live(() => query(store))
          .subscribe({
            next(value) {
              snapshot = { status: 'ready', value };
              onChange();
            },
            error(error) {
              snapshot = { status: 'error', error };
              onChange();
            },
          });
        return () => sub.unsubscribe();
      },
    };
  }, [store, ...deps]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
