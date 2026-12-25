import { useMemo, useRef, useSyncExternalStore, type DependencyList } from 'react';
import { toKarteiError, type KarteiStore } from '@kartei/core';
import { needsReload } from '../errors/ActionErrorNotice';
import { backgroundError } from '../errors/backgroundError';
import { logger } from '../errors/logger';
import { useStore } from './StoreProvider';

export type LiveState<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  /** `final` is set once the automatic retries are used up. */
  | { status: 'error'; error: unknown; final: boolean };

export interface LiveOptions {
  /**
   * The view makes no sense without this query: when it finally fails without ever having had a
   * value, the error goes to the error boundary of the area instead of staying a blank page.
   */
  critical?: boolean;
  /**
   * Runs the same query again when it changes (a minute passed, an import finished). Unlike
   * `deps` it does not ask for something else, so the last value stays valid if the run fails.
   */
  refresh?: unknown;
}

const LOADING = { status: 'loading' } as const;
/** A failed live query is over, so it is subscribed again after these pauses. */
const RETRY_DELAYS_MS = [250, 1_000, 4_000];
/** After that it is looked at now and then, and whenever the app comes back to the front. */
const SLOW_RETRY_MS = 30_000;

/**
 * Live query over `store.live` (ADR 0006): re-emits after relevant writes, also from other tabs.
 * `deps` lists the values the query closes over (like useMemo).
 *
 * A failure is retried a few times. Once the query had a value it keeps it, so a hiccup of the
 * storage never tears down a form somebody is typing in. When the quick retries are used up, the
 * app hints at the failure (old data must not look current) and the query keeps trying slowly.
 */
export function useLive<T>(
  query: (store: KarteiStore) => Promise<T>,
  deps: DependencyList = [],
  options: LiveOptions = {},
): LiveState<T> {
  const store = useStore();
  // Last ready value: kept while a changed query loads, so the UI does not flash "loading".
  const last = useRef<LiveState<T>>(LOADING);
  // One object per question asked; `had` tells whether it was ever answered.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asked = useMemo(() => ({ had: false }), [store, ...deps]);
  const { critical = false, refresh } = options;
  const source = useMemo(() => {
    let snapshot: LiveState<T> = last.current;
    return {
      getSnapshot: () => snapshot,
      subscribe: (onChange: () => void) => {
        let attempts = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let sub: { unsubscribe(): void } | undefined;
        let active = true;
        let waiting = false;
        const connect = (): void => {
          waiting = false;
          // Dexie keeps a failed subscription open; it must go before the next one starts.
          let over = false;
          const own = store
            .live(() => query(store))
            .subscribe({
              next(value) {
                if (!active || over) return;
                attempts = 0;
                asked.had = true;
                snapshot = { status: 'ready', value };
                last.current = snapshot;
                onChange();
              },
              error(error) {
                if (!active || over) return;
                over = true;
                sub?.unsubscribe();
                sub = undefined;
                const { code } = toKarteiError(error);
                const attempt = attempts++;
                const final = needsReload(code) || attempt >= RETRY_DELAYS_MS.length;
                if (!final) logger.warn('live query failed, trying again', { err: error, code });
                else if (attempt <= RETRY_DELAYS_MS.length) {
                  logger.error('live query failed', { err: error, code });
                  // The boundary shows critical ones, the shell those that need a reload.
                  if (!needsReload(code) && (asked.had || !critical)) backgroundError.raise();
                }
                waiting = !needsReload(code);
                if (waiting) timer = setTimeout(connect, RETRY_DELAYS_MS[attempt] ?? SLOW_RETRY_MS);
                if (asked.had) return;
                snapshot = { status: 'error', error, final };
                onChange();
              },
            });
          // `over` is already set if the store failed while subscribing.
          if (over) own.unsubscribe();
          else sub = own;
        };
        const onVisible = (): void => {
          if (!waiting || document.visibilityState !== 'visible') return;
          clearTimeout(timer);
          connect();
        };
        document.addEventListener('visibilitychange', onVisible);
        connect();
        return () => {
          document.removeEventListener('visibilitychange', onVisible);
          active = false;
          clearTimeout(timer);
          sub?.unsubscribe();
        };
      },
    };
    // The caller lists the query's dependencies in `deps` (checked via additionalHooks).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, refresh]);
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot);
  if (critical && state.status === 'error' && state.final) throw state.error;
  return state;
}
