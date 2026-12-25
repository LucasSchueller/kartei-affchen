import { toKarteiError } from '@kartei/core';
import { logger } from './logger';
import type { WorkerErrorDetail } from './workerError';

/** Logs a failed user action (error and code only, never card content; ADR 0009). */
export function logActionError(area: string, err: unknown): void {
  logger.error('action failed', { err, code: toKarteiError(err).code, area });
}

/** Runs in the page: the worker has no log of its own. */
export function logWorkerError(area: string, code: string, detail?: WorkerErrorDetail): void {
  const err = new Error('worker failed');
  err.name = detail?.name ?? 'unknown';
  err.stack = detail?.frames ?? '';
  logger.error('worker failed', { area, code, err });
}
