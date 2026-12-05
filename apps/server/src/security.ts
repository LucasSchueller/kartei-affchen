import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** CSP for the HTML shell. Inline styles stay allowed because React sets `style` attributes. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const isApi = (path: string): boolean => path === '/api' || path.startsWith('/api/');

/**
 * CSRF protection for state-changing `/api/*` requests (ADR 0012 section 7).
 * `Origin` must equal the origin of `BASE_URL`; without `Origin` only
 * `Sec-Fetch-Site: same-origin` passes, else 403 `csrf`. Requests that carry a body need
 * `Content-Type: application/json`, else 415. Bearer requests without a cookie are exempt.
 * Without a `baseUrl` no `Origin` can match, so only the `Sec-Fetch-Site` path remains.
 */
export function csrfGuard(baseUrl: string | undefined): MiddlewareHandler {
  const expected = baseUrl === undefined ? null : new URL(baseUrl).origin;
  return async (c, next) => {
    if (!MUTATING.has(c.req.method) || !isApi(c.req.path)) return next();

    const bearerOnly =
      /^bearer\s/i.test(c.req.header('authorization') ?? '') &&
      c.req.header('cookie') === undefined;
    if (bearerOnly) return next();

    const origin = c.req.header('origin');
    const allowed =
      origin !== undefined
        ? expected !== null && origin === expected
        : c.req.header('sec-fetch-site') === 'same-origin';
    if (!allowed) return c.json({ error: 'csrf' }, 403);

    const length = c.req.header('content-length');
    const hasBody =
      (length !== undefined && length !== '0') ||
      c.req.header('transfer-encoding') !== undefined ||
      c.req.header('content-type') !== undefined;
    if (hasBody) {
      const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
      if (type !== 'application/json') return c.json({ error: 'unsupported_media_type' }, 415);
    }
    return next();
  };
}

/**
 * Response headers: `nosniff` and referrer policy everywhere, CSP and `X-Frame-Options`
 * for HTML, `Cache-Control: no-store` for `/api/*` (unless a route chose its own).
 */
export function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if ((c.res.headers.get('content-type') ?? '').startsWith('text/html')) {
      c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
      c.header('X-Frame-Options', 'DENY');
    }
    if (isApi(c.req.path) && c.res.headers.get('cache-control') === null) {
      c.header('Cache-Control', 'no-store');
    }
  };
}

/** Rejects bodies larger than `maxBytes` with 413 `payload_too_large` (also while streaming). */
export function jsonBodyLimit(maxBytes: number): MiddlewareHandler {
  return bodyLimit({
    maxSize: maxBytes,
    onError: (c) => c.json({ error: 'payload_too_large' }, 413),
  });
}
