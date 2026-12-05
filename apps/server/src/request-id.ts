import type { MiddlewareHandler } from 'hono';
import { createTrustMatcher, normalizeIp } from './ip.js';
import { defaultRemote, type RemoteAddressGetter } from './proxy.js';
import { uuidv7 } from './uuid7.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const VALID_ID = /^[A-Za-z0-9._-]{8,128}$/;

export type RequestIdVariables = { reqId: string };

/**
 * Assigns a request ID. An incoming `X-Request-Id` is only taken over when the socket
 * peer is a trusted proxy (same rule as `X-Forwarded-For`) and the value is well-formed.
 */
export function requestIdMiddleware(
  trustedProxies: readonly string[],
  getRemote: RemoteAddressGetter = defaultRemote,
): MiddlewareHandler<{ Variables: RequestIdVariables }> {
  const isTrusted = createTrustMatcher(trustedProxies);
  return async (c, next) => {
    let id: string | undefined;
    try {
      const remote = getRemote(c);
      const peer = remote === undefined ? null : normalizeIp(remote);
      const incoming = c.req.header('x-request-id');
      if (peer !== null && isTrusted(peer) && incoming !== undefined && VALID_ID.test(incoming)) {
        id = incoming;
      }
    } catch {
      id = undefined;
    }
    const reqId = id ?? uuidv7();
    c.set('reqId', reqId);
    c.header(REQUEST_ID_HEADER, reqId);
    await next();
    c.res.headers.set(REQUEST_ID_HEADER, reqId);
  };
}
