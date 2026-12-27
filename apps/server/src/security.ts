import type { MiddlewareHandler } from 'hono';
import type { AppClientVariables } from './app-client.js';
import { bodyLimit } from 'hono/body-limit';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** CSP for the HTML shell. Inline styles stay allowed because React sets `style` attributes. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'", // sql.js (Anki import) compiles WebAssembly
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:", // service worker, import workers
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const isApi = (path: string): boolean => path === '/api' || path.startsWith('/api/');

/** Options of {@link csrfGuard}. */
export interface CsrfOptions {
  /**
   * Allowed `Content-Type` values (media type only) per path prefix for requests with a body.
   * The longest matching prefix wins; paths without a match use `['application/json']`.
   * Example: `{ '/api/media/upload': ['application/offset+octet-stream'] }` for tus (M7).
   */
  contentTypes?: Readonly<Record<string, readonly string[]>>;
}

const DEFAULT_TYPES: readonly string[] = ['application/json'];

/**
 * CSRF protection for state-changing `/api/*` requests (ADR 0012 section 7).
 * `Origin` must equal the origin of `BASE_URL` for all of `/api/*`; without `Origin` only
 * `Sec-Fetch-Site: same-origin` passes, else 403 `csrf`. Requests that carry a body need an
 * allowed `Content-Type` (default JSON, see {@link CsrfOptions}), else 415.
 * Without a `baseUrl` no `Origin` can match, so only the `Sec-Fetch-Site` path remains.
 *
 * Bearer requests without a cookie are exempt (browsers never add `Authorization` on their
 * own, so it is no CSRF vector). `Authorization` is never treated as a session: sessions
 * only come from the cookie, and a request with a cookie is always checked.
 *
 * The packaged app (`appClient`, ADR 0028) is exempt from the origin check: its cookies are
 * ignored, so there is no session a foreign page could ride on. The body checks stay.
 */
export function csrfGuard(
  baseUrl: string | undefined,
  options: CsrfOptions = {},
): MiddlewareHandler<{ Variables: AppClientVariables }> {
  const expected = baseUrl === undefined ? null : new URL(baseUrl).origin;
  const prefixes = Object.entries(options.contentTypes ?? {}).sort(
    (a, b) => b[0].length - a[0].length,
  );
  const typesFor = (path: string): readonly string[] =>
    prefixes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ??
    DEFAULT_TYPES;
  return async (c, next) => {
    if (!MUTATING.has(c.req.method) || !isApi(c.req.path)) return next();

    const bearerOnly =
      /^bearer\s/i.test(c.req.header('authorization') ?? '') &&
      c.req.header('cookie') === undefined;
    if (bearerOnly) return next();

    const origin = c.req.header('origin');
    const allowed =
      c.get('appClient') !== undefined ||
      (origin !== undefined
        ? expected !== null && origin === expected
        : c.req.header('sec-fetch-site') === 'same-origin');
    if (!allowed) return c.json({ error: 'csrf' }, 403);

    const length = c.req.header('content-length');
    const hasBody =
      (length !== undefined && length !== '0') ||
      c.req.header('transfer-encoding') !== undefined ||
      c.req.header('content-type') !== undefined;
    if (hasBody) {
      const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
      if (type === undefined || !typesFor(c.req.path).includes(type))
        return c.json({ error: 'unsupported_media_type' }, 415);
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
