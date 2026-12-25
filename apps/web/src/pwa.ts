import { logger } from './errors/logger';
import { registerSW } from 'virtual:pwa-register';

export interface PwaHandle {
  /** Activates the waiting service worker and reloads. Call only on user request. */
  reload: () => void;
  /** Asks the browser to look for a new service worker (a waiting one raises `onNeedRefresh`). */
  checkForUpdate: () => void;
}

/**
 * Registers the service worker with the "prompt" strategy: no automatic reload.
 * `onNeedRefresh` fires when a new version is waiting.
 */
export function setupPwa(onNeedRefresh: () => void): PwaHandle {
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
      // The button must do something even if the new version cannot be activated.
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
