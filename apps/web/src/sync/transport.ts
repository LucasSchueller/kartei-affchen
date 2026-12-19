import { SyncTransportError, type SyncTransport } from '@kartei/sync-client';
import {
  HelloResponseSchema,
  PushResponseSchema,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@kartei/sync-protocol';
import type { PullResponse } from '@kartei/sync-protocol';
import { z, type ZodType } from 'zod';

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
 * Fetch transport for `/api/sync/*` (ADR 0017 sections 6, 12). Same-origin cookie auth; the
 * browser adds `Origin` to POSTs itself, which satisfies the CSRF guard. Failures become
 * {@link SyncTransportError}: with the HTTP status if the server answered, without one for
 * network failures and unreadable answers. Messages never contain request or response bodies.
 */
export function createFetchTransport(fetchFn: SyncFetch = (i, o) => fetch(i, o)): SyncTransport {
  async function call<T>(path: string, schema: ZodType<T>, init: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(path, {
        ...init,
        credentials: 'same-origin',
        headers: {
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
      });
    } catch {
      throw new SyncTransportError('network error');
    }
    if (!res.ok) throw new SyncTransportError(`sync request failed (${res.status})`, res.status);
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
    hello: (r) =>
      call('/api/sync/hello', HelloResponseSchema, { method: 'POST', body: JSON.stringify(r) }),
    push: (r) =>
      call('/api/sync/push', PushResponseSchema, { method: 'POST', body: JSON.stringify(r) }),
    pull: (cursor, limit, deviceId) =>
      call(
        `/api/sync/pull?${new URLSearchParams({
          cursor: String(cursor),
          limit: String(limit),
          deviceId,
        }).toString()}`,
        PullSchema,
        { method: 'GET' },
      ),
  };
}
