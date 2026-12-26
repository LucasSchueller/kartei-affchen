import { toKarteiError } from '@kartei/core';
import { backgroundError } from './backgroundError';
import { logger } from './logger';
import { setLastError } from './lastError';

/**
 * A cancelled request (`DOMException`) harms nobody. Dexie rejects with its own error class of the
 * same name when a transaction was cut off: that write is lost and must be shown.
 */
const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/** Logs uncaught errors and unhandled rejections (ADR 0009) and lets the app hint at them; returns a function to remove them. */
export function installGlobalHandlers(target: Window = window): () => void {
  const onError = (e: ErrorEvent): void => {
    // Browsers report this harmless layout notice as an error without an error object.
    if (e.message.startsWith('ResizeObserver loop')) return;
    const err: unknown = e.error ?? new Error('uncaught error');
    setLastError(err);
    logger.error('uncaught error', { err, code: toKarteiError(err).code });
    // Without an error object it comes from a foreign script (extension): nothing of ours broke.
    if (e.error) backgroundError.raise();
  };
  const onRejection = (e: PromiseRejectionEvent): void => {
    if (isAbort(e.reason)) {
      logger.warn('unhandled abort', { err: e.reason });
      return;
    }
    setLastError(e.reason);
    logger.error('unhandled rejection', { err: e.reason, code: toKarteiError(e.reason).code });
    backgroundError.raise();
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
