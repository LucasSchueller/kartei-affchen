import {
  SyncTransportError,
  type SyncRequestContext,
  type SyncTransport,
} from '@kartei/sync-client';
import {
  HelloResponseSchema,
  PushResponseSchema,
  SYNC_ACCOUNT_HEADER,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@kartei/sync-protocol';
import type { PullResponse } from '@kartei/sync-protocol';
import { z, type ZodType } from 'zod';
import { limitedFetch } from '../net/limitedFetch';
import { serverFetch } from '../platform/serverFetch';

/**
 * Pull answers are only shape-checked here: a newer server may send tables or fields this
 * version does not know, and those items belong in the engine's quarantine (ADR 0017
 * section 11), not in a failing request.
 */
const PullShape = z.looseObject({
  instanceId: z.string(),
  serverTime: z.number(),
  cursor: z.number(),
  hasMore: z.boolean(),
  changes: z.array(z.unknown()),
  logs: z.array(z.unknown()),
  purged: z.array(z.unknown()),
});
const PullSchema = PullShape as unknown as ZodType<PullResponse>;

export type SyncFetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Generous, because a full packet has to get through a slow uplink; it only has to end the
 * requests that would hang forever and keep the sync lock.
 */
const SYNC_TIMEOUT_MS = 5 * 60_000;

/** The `error` code of a failed answer (never the whole body). */
async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fetch transport for `/api/sync/*` (ADR 0017 sections 6, 12). Same-origin cookie auth; the
 * browser adds `Origin` to POSTs itself, which satisfies the CSRF guard. Failures become
 * {@link SyncTransportError}: with the HTTP status if the server answered, without one for
 * network failures and unreadable answers. Messages never contain request or response bodies.
 */
export function createFetchTransport(
  fetchFn: SyncFetch = limitedFetch({ totalMs: SYNC_TIMEOUT_MS }, (input, init) =>
    serverFetch(input as string, init),
  ),
): SyncTransport {
  async function call<T>(
    path: string,
    schema: ZodType<T>,
    init: RequestInit,
    ctx: SyncRequestContext,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(path, {
        ...init,
        credentials: 'same-origin',
        ...(ctx.signal ? { signal: ctx.signal } : {}),
        headers: {
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
          [SYNC_ACCOUNT_HEADER]: ctx.accountId,
        },
      });
    } catch {
      throw new SyncTransportError('network error');
    }
    if (!res.ok) {
      throw new SyncTransportError(
        `sync request failed (${res.status})`,
        res.status,
        await errorCode(res),
        res.headers.get('X-Request-Id') ?? undefined,
      );
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new SyncTransportError('unreadable sync answer');
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new SyncTransportError('unexpected sync answer');
    return parsed.data;
  }

  return {
    hello: (r, ctx) =>
      call(
        '/api/sync/hello',
        HelloResponseSchema,
        { method: 'POST', body: JSON.stringify(r) },
        ctx,
      ),
    push: (r, ctx) =>
      call('/api/sync/push', PushResponseSchema, { method: 'POST', body: JSON.stringify(r) }, ctx),
    pull: (cursor, limit, deviceId, ctx) =>
      call(
        `/api/sync/pull?${new URLSearchParams({
          cursor: String(cursor),
          limit: String(limit),
          deviceId,
        }).toString()}`,
        PullSchema,
        { method: 'GET' },
        ctx,
      ),
  };
}
