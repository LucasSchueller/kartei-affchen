import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createTrustMatcher, normalizeIp } from './ip.js';

export interface ClientInfo {
  clientIp: string;
  forwardedProto: 'http' | 'https';
}

export type ProxyVariables = ClientInfo;

export interface ResolveInput {
  /** Socket peer address. */
  remote: string | undefined;
  /** `X-Forwarded-For` header lines (comma lists allowed). */
  forwardedFor: readonly string[];
  /** `X-Forwarded-Proto` header lines. */
  forwardedProto: readonly string[];
}

export const UNKNOWN_IP = 'unknown';

/**
 * Resolves the client IP per ADR 0003: `X-Forwarded-For` is only honoured when
 * the socket peer is trusted; it is walked right to left, skipping trusted hops.
 */
export function createClientResolver(
  trustedProxies: readonly string[],
): (input: ResolveInput) => ClientInfo {
  const isTrusted = createTrustMatcher(trustedProxies);
  return ({ remote, forwardedFor, forwardedProto }) => {
    const peer = remote === undefined ? null : normalizeIp(remote);
    if (peer === null) return { clientIp: remote ?? UNKNOWN_IP, forwardedProto: 'http' };
    if (!isTrusted(peer)) return { clientIp: peer, forwardedProto: 'http' };

    const hops = forwardedFor.flatMap((line) => line.split(',')).map((h) => h.trim());
    // An empty header (single empty entry) means "no entries".
    const entries = hops.length === 1 && hops[0] === '' ? [] : hops;

    let clientIp = peer;
    for (let i = entries.length - 1; i >= 0; i--) {
      const hop = normalizeIp(entries[i] ?? '');
      if (hop === null) break;
      clientIp = hop;
      if (!isTrusted(hop)) break;
    }

    const protos = forwardedProto
      .flatMap((line) => line.split(','))
      .map((p) => p.trim().toLowerCase());
    return { clientIp, forwardedProto: protos[protos.length - 1] === 'https' ? 'https' : 'http' };
  };
}

export type RemoteAddressGetter = (c: Context) => string | undefined;

export const defaultRemote: RemoteAddressGetter = (c) => {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
};

/**
 * Resolves the client IP per request. `onUntrustedForwardedFor` is called at most once per
 * middleware instance (one per process) when `X-Forwarded-For` arrives from an untrusted
 * peer, a hint for a wrong `TRUSTED_PROXIES`; it receives no address.
 */
export function clientIpMiddleware(
  trustedProxies: readonly string[],
  getRemote: RemoteAddressGetter = defaultRemote,
  onUntrustedForwardedFor?: () => void,
): MiddlewareHandler<{ Variables: ProxyVariables }> {
  const resolve = createClientResolver(trustedProxies);
  const isTrusted = createTrustMatcher(trustedProxies);
  let warned = false;
  return async (c, next) => {
    const headers = c.req.raw.headers;
    if (!warned && onUntrustedForwardedFor !== undefined && headers.has('x-forwarded-for')) {
      const remote = getRemote(c);
      const peer = remote === undefined ? null : normalizeIp(remote);
      if (peer === null || !isTrusted(peer)) {
        warned = true;
        onUntrustedForwardedFor();
      }
    }
    const info = resolve({
      remote: getRemote(c),
      // Headers.get() joins repeated header lines with ", ".
      forwardedFor: [headers.get('x-forwarded-for') ?? ''],
      forwardedProto: [headers.get('x-forwarded-proto') ?? ''],
    });
    c.set('clientIp', info.clientIp);
    c.set('forwardedProto', info.forwardedProto);
    await next();
  };
}
