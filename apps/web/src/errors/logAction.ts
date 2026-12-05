import { toKarteiError } from '@kartei/core';
import { logger } from './logger';

/** Logs a failed user action (error and code only, never card content; ADR 0009). */
export function logActionError(area: string, err: unknown): void {
  logger.error('action failed', { err, code: toKarteiError(err).code, area });
}
