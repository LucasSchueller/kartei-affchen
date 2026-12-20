import { ipRateKey, type AuthService, type LimitRule } from '@kartei/auth';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../app.js';
/**
 * Counts the request against an IP rule (`sign_in_ip`, `register_ip`, `forgot_ip`, `auth_ip`).
 * The key is `ipRateKey(clientIp)`: the socket address unless it comes from a trusted proxy
 * (ADR 0003), IPv6 reduced to its /64 prefix. Over the limit: 429 `rate_limited`.
 */
export function ipLimit(
  auth: Pick<AuthService, 'limiter'>,
  rule: LimitRule | ((path: string, method: string) => LimitRule),
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const res = await auth.limiter.hit(
      typeof rule === 'function' ? rule(c.req.path, c.req.method) : rule,
      ipRateKey(c.get('clientIp')),
    );
    if (!res.allowed) {
      c.header('Retry-After', String(res.retryAfterSeconds));
      return c.json({ error: 'rate_limited', retryAfterSeconds: res.retryAfterSeconds }, 429);
    }
    return next();
  };
}
