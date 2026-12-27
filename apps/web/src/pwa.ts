import { logger } from './errors/logger';
import { IS_APP } from './platform/shell';
import { registerSW } from 'virtual:pwa-register';

export interface PwaHandle {
  /** Activates the waiting service worker and reloads. Call only on user request. */
  reload: () => void;
  /** Asks the browser to look for a new service worker (a waiting one raises `onNeedRefresh`). */
  checkForUpdate: () => void;
}

/** Longest wait for the new service worker to take over. */
const TAKEOVER_MS = 3_000;

/**
 * Registers the service worker with the "prompt" strategy: no automatic reload.
 * `onNeedRefresh` fires when a new version is waiting.
 */
export function setupPwa(onNeedRefresh: () => void): PwaHandle {
  // The packaged app brings its files along; a new version comes as a new app.
  if (IS_APP) return { reload: () => window.location.reload(), checkForUpdate: () => undefined };
  let registration: ServiceWorkerRegistration | undefined;
  const update = registerSW({
    onNeedRefresh,
    onRegisterError: (e: unknown) => logger.warn('service worker failed', { err: e }),
    onRegisteredSW: (_url, r) => {
      registration = r;
    },
  });
  return {
    reload: () => {
      // `update` only wakes a waiting worker; the reload follows once that one took over. The
      // button must also do something without a waiting worker or if it never takes over.
      if (!registration?.waiting) return window.location.reload();
      setTimeout(() => window.location.reload(), TAKEOVER_MS);
      update(true).catch((e: unknown) => {
        logger.warn('update failed', { err: e });
        window.location.reload();
      });
    },
    checkForUpdate: () => {
      registration?.update().catch((e: unknown) => logger.warn('update check failed', { err: e }));
    },
  };
}
