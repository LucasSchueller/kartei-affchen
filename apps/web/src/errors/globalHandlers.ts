import { toKarteiError } from '@kartei/core';
import { logger } from './logger';
import { setLastError } from './lastError';

/** Logs uncaught errors and unhandled rejections (ADR 0009); returns a function to remove them. */
export function installGlobalHandlers(target: Window = window): () => void {
  const onError = (e: ErrorEvent): void => {
    const err: unknown = e.error ?? new Error('uncaught error');
    setLastError(err);
    logger.error('uncaught error', { err, code: toKarteiError(err).code });
  };
  const onRejection = (e: PromiseRejectionEvent): void => {
    setLastError(e.reason);
    logger.error('unhandled rejection', { err: e.reason, code: toKarteiError(e.reason).code });
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
