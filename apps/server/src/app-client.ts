import type { MiddlewareHandler } from 'hono';

/**
 * Origins of the packaged app (Capacitor): its WebView serves the bundled web app from
 * `https://localhost` on Android and `capacitor://localhost` on iOS (ADR 0028).
 */
export const APP_ORIGINS: ReadonlySet<string> = new Set([
  'https://localhost',
  'capacitor://localhost',
]);

/** Answer header with the session token for the app; `none` means the session ended. */
export const APP_SESSION_HEADER = 'X-Kartei-Session';
export const APP_SESSION_NONE = 'none';

/** Set for requests of the packaged app; `cookie` replaces whatever the request sent. */
export type AppClientVariables = { appClient?: { cookie: string | null } };

const ALLOWED_HEADERS = [
  'Authorization',
  'Content-Type',
  'If-None-Match',
  'Tus-Resumable',
  'Upload-Length',
  'Upload-Metadata',
  'Upload-Offset',
  'X-Sync-Account',
  'X-Sync-Protocol',
].join(', ');
const EXPOSED_HEADERS = [
  APP_SESSION_HEADER,
  'ETag',
  'Retry-After',
  'Tus-Resumable',
  'Upload-Length',
  'Upload-Offset',
  'X-Request-Id',
].join(', ');

/** Name Better Auth gives the session cookie (`cookiePrefix` and `useSecureCookies`). */
const sessionCookieName = (baseUrl: string | undefined): string =>
  `${baseUrl?.startsWith('https:') ? '__Secure-' : ''}kartei.session_token`;

/** The characters of a signed, URL-encoded token: nothing that could add a second cookie. */
const TOKEN = /^bearer ([\w.~%+/=-]{1,1024})$/i;

/** Better Auth's own endpoints need a browser on our origin (Google, passkeys). */
const isBrowserOnly = (path: string): boolean => path.startsWith('/api/auth/ba/');

/**
 * Lets the packaged app use the normal account sessions without cookies (ADR 0028).
 * Only for {@link APP_ORIGINS}: answers CORS, ignores cookies, reads the session from
 * `Authorization: Bearer` and returns a new one in {@link APP_SESSION_HEADER} instead of
 * `Set-Cookie`. No `Access-Control-Allow-Credentials`: a page on one of these origins never
 * gets to use the cookie of a signed-in browser. All other requests pass unchanged.
 */
export function appClientMiddleware(
  baseUrl: string | undefined,
): MiddlewareHandler<{ Variables: AppClientVariables }> {
  const cookieName = sessionCookieName(baseUrl);
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (origin === undefined || !APP_ORIGINS.has(origin)) return next();

    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE',
        'Access-Control-Allow-Headers': ALLOWED_HEADERS,
        'Access-Control-Max-Age': '7200',
        Vary: 'Origin',
      });
    }

    const token = TOKEN.exec(c.req.header('authorization') ?? '')?.[1];
    c.set('appClient', { cookie: token === undefined ? null : `${cookieName}=${token}` });

    if (isBrowserOnly(c.req.path)) c.res = c.json({ error: 'not_found' }, 404);
    else await next();

    const headers = c.res.headers;
    const lines = headers.getSetCookie();
    c.header('Set-Cookie', undefined);
    for (const line of lines) {
      if (!line.startsWith(`${cookieName}=`)) continue;
      const value = line.slice(cookieName.length + 1).split(';', 1)[0] ?? '';
      const ended = value === '' || /;\s*max-age=0(;|$)/i.test(line);
      c.header(APP_SESSION_HEADER, ended ? APP_SESSION_NONE : value);
    }
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Access-Control-Expose-Headers', EXPOSED_HEADERS);
    c.header('Vary', 'Origin', { append: true });
  };
}
