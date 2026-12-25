import { dbErrorCode, isDbUnavailable } from '@kartei/db';

export interface HttpFailure {
  status: 500 | 503 | 507;
  error: 'internal_error' | 'unavailable' | 'storage_full';
  /** Seconds for `Retry-After`; only where waiting helps. */
  retryAfter?: number;
}

const DISK_FULL = new Set(['ENOSPC', 'EDQUOT', '53100']);
const RETRY_AFTER_SECONDS = 10;

/**
 * Turns an unexpected error into an answer the app can act on: an outage passes (503), a full
 * disk needs the operator (507), everything else is a defect (500).
 */
export function httpFailure(err: unknown): HttpFailure {
  if (isDbUnavailable(err))
    return { status: 503, error: 'unavailable', retryAfter: RETRY_AFTER_SECONDS };
  if (DISK_FULL.has(dbErrorCode(err) ?? '')) return { status: 507, error: 'storage_full' };
  return { status: 500, error: 'internal_error' };
}

/** Name and code of an error for log fields; messages may hold SQL, parameters or paths. */
export function errorFields(err: unknown): { name: string; code: string | null } {
  return { name: err instanceof Error ? err.name : 'unknown', code: dbErrorCode(err) ?? null };
}

/** Text Postgres cannot store: NUL characters, lone surrogates, broken encoding. */
export function isUnstorableText(err: unknown): boolean {
  return ['22P05', '22P02', '22021'].includes(dbErrorCode(err) ?? '');
}
