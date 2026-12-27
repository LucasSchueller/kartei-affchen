export type ErrorCode =
  | 'not_found'
  | 'gone'
  | 'stale'
  | 'validation'
  | 'storage_quota'
  | 'storage_unavailable'
  /** The browser dropped the connection or the transaction; trying again usually works. */
  | 'storage_interrupted'
  | 'version_change'
  | 'blocked'
  | 'conflict'
  | 'network'
  | 'unknown';

export type ErrorDetails = Readonly<Record<string, string | number | boolean>>;

/** Expected failure that is part of an interface (ADR 0009). `details` never carry content. */
export class KarteiError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly details?: ErrorDetails;

  constructor(
    code: ErrorCode,
    message: string,
    o: {
      cause?: unknown;
      retryable?: boolean;
      details?: Record<string, string | number | boolean>;
    } = {},
  ) {
    super(message, o.cause === undefined ? undefined : { cause: o.cause });
    this.name = 'KarteiError';
    this.code = code;
    this.retryable = o.retryable ?? false;
    if (o.details) this.details = o.details;
  }
}

export function isKarteiError(e: unknown): e is KarteiError {
  return e instanceof KarteiError;
}

/** Wraps anything thrown: a KarteiError stays, everything else becomes 'unknown' (not retryable). */
export function toKarteiError(e: unknown): KarteiError {
  if (isKarteiError(e)) return e;
  if (e instanceof Error) return new KarteiError('unknown', e.message, { cause: e });
  if (typeof e === 'string') return new KarteiError('unknown', e, { cause: e });
  return new KarteiError('unknown', 'unknown error', { cause: e });
}
