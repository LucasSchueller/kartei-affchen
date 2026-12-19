import type {
  HelloRequest,
  HelloResponse,
  PullResponse,
  PushRequest,
  PushResponse,
} from '@kartei/sync-protocol';

/** Wire access of the engine; fetch-based in apps/web, in-process in tests (ADR 0017 section 12). */
export interface SyncTransport {
  hello(r: HelloRequest, ctx: SyncRequestContext): Promise<HelloResponse>;
  push(r: PushRequest, ctx: SyncRequestContext): Promise<PushResponse>;
  pull(
    cursor: number,
    limit: number,
    deviceId: string,
    ctx: SyncRequestContext,
  ): Promise<PullResponse>;
}

/** Passed by the engine with every request (ADR 0017 sections 6, 10). */
export interface SyncRequestContext {
  /** Account the cycle runs for; sent as `X-Sync-Account`. */
  accountId: string;
  /** Aborted by `stop()` or an account change; transports hand it to `fetch`. */
  signal?: AbortSignal;
}

/**
 * Failure of a transport call. `status` is the HTTP status if the server answered; without a
 * status the error counts as a network failure. Any other thrown error is treated the same way.
 */
export class SyncTransportError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** `error` code of the answer body, if the server sent one. */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'SyncTransportError';
  }
}

export type FailureKind =
  'updateRequired' | 'unauthorized' | 'accountMismatch' | 'instanceMismatch' | 'retry';

/** Maps a thrown error to the reaction of ADR 0017 section 12. */
export function classifyFailure(e: unknown): FailureKind {
  const status = e instanceof SyncTransportError ? e.status : undefined;
  if (status === 409 && e instanceof SyncTransportError && e.code === 'accountMismatch')
    return 'accountMismatch';
  if (status === 426) return 'updateRequired';
  if (status === 401) return 'unauthorized';
  if (status === 409) return 'instanceMismatch';
  return 'retry';
}
