import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { recomputeSchedule } from '@kartei/scheduler';
import {
  createSyncEngine,
  createSyncTriggers,
  SyncTransportError,
  type SyncEngine,
  type SyncProblem,
  type SyncStatusView,
} from '@kartei/sync-client';
import { useAccount } from '../account/useAccount';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { browserTriggerEnv } from './browserEnv';
import { setMediaEnsure } from '../media/ensure';
import { SyncContext, type MediaIssue } from './context';
import { createWebMedia, requestPersistentStorage } from './media';
import { SyncAlerts } from './SyncAlerts';
import { attachSyncTriggers } from './domTriggers';
import { createSyncLock } from './lock';
import { createFetchTransport } from './transport';

/** Being offline is normal and must not push real problems out of the short log. */
function logSyncProblem({ what, kind, count, error }: SyncProblem): void {
  const e = error instanceof SyncTransportError ? error : null;
  const fields: Record<string, string | number> = {
    what,
    ...(kind ? { kind } : {}),
    ...(count === undefined ? {} : { count }),
    ...(e?.status === undefined ? {} : { status: e.status }),
    ...(e?.code === undefined ? {} : { code: e.code }),
    ...(e?.requestId === undefined ? {} : { requestId: e.requestId }),
  };
  if (kind === 'network') logger.info('sync problem', fields);
  else logger.warn('sync problem', { ...fields, err: error });
}

/**
 * Runs the sync engine while a user is signed in (ADR 0017 section 12). Signed out, unknown or
 * accounts off: no engine, nothing is fetched, the app works as before (offline first). Sync
 * never blocks the UI; failures only show up in the status.
 */
export function SyncProvider({
  children,
  onUpdateRequired,
}: {
  children: ReactNode;
  /** The server refuses this client version (426): look for a new service worker. */
  onUpdateRequired?: () => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const { state, refresh } = useAccount();
  const userId = state.status === 'signedIn' ? state.user.id : null;
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [view, setView] = useState<SyncStatusView | null>(null);
  const [mediaIssue, setMediaIssue] = useState<MediaIssue | null>(null);

  useEffect(() => {
    if (userId === null || !store.sync) {
      setEngine(null);
      setView(null);
      return undefined;
    }
    requestPersistentStorage();
    const media = createWebMedia({ store, accountId: userId, onIssue: setMediaIssue });
    setMediaEnsure(store, (id) => media.downloader.ensure(id));
    const created = createSyncEngine({
      store,
      transport: createFetchTransport(),
      clock: () => Date.now(),
      recompute: recomputeSchedule,
      accountId: userId,
      goneDeckName: t('sync.goneDeckName'),
      lock: createSyncLock(),
      media: media.hooks,
      onProblem: logSyncProblem,
    });
    const detach = attachSyncTriggers(
      createSyncTriggers({
        request: (reason) => created.request(reason),
        isOnline: () => navigator.onLine,
        isVisible: () => document.visibilityState === 'visible',
      }),
      browserTriggerEnv,
    );
    setEngine(created);
    setView(created.getStatus());
    const unsubscribe = created.subscribe(setView);
    void created
      .refreshPending()
      .catch((e: unknown) => logger.warn('sync pending failed', { err: e }));
    return () => {
      unsubscribe();
      detach();
      created.stop();
      setMediaEnsure(store, null);
      setMediaIssue(null);
      setEngine(null);
      setView(null);
    };
  }, [store, userId, t]);

  const status = view?.status;
  useEffect(() => {
    if (status === 'updateRequired') onUpdateRequired?.();
    // The session cookie is no longer valid: let the account state find out.
    if (status === 'unauthorized') void refresh();
  }, [status, onUpdateRequired, refresh]);

  const value = useMemo(() => ({ engine, view, mediaIssue }), [engine, view, mediaIssue]);
  return (
    <SyncContext.Provider value={value}>
      <SyncAlerts />
      {children}
    </SyncContext.Provider>
  );
}
