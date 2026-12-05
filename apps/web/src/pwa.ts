import { registerSW } from 'virtual:pwa-register';

export interface PwaHandle {
  /** Activates the waiting service worker and reloads. Call only on user request. */
  reload: () => void;
}

/**
 * Registers the service worker with the "prompt" strategy: no automatic reload.
 * `onNeedRefresh` fires when a new version is waiting.
 */
export function setupPwa(onNeedRefresh: () => void): PwaHandle {
  const update = registerSW({ onNeedRefresh });
  return { reload: () => void update(true) };
}
