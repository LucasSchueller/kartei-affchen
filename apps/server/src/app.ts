import type { Logger } from '@kartei/log';
import { Hono, type Context } from 'hono';
import { matchedRoutes } from 'hono/route';
import { appClientMiddleware, type AppClientVariables } from './app-client.js';
import { buildHealthReport, type CheckDatabase } from './health.js';
import { clientIpMiddleware, type ProxyVariables, type RemoteAddressGetter } from './proxy.js';
import { httpFailure } from './errors.js';
import { redactDbError, silentLogger } from './logging.js';
import { MEDIA_CSRF_CONTENT_TYPES } from './media/routes.js';
import { requestIdMiddleware, type RequestIdVariables } from './request-id.js';
import { csrfGuard, type CsrfOptions, jsonBodyLimit, securityHeaders } from './security.js';
import { staticHandler } from './static.js';

export interface AppDeps {
  /** `SELECT 1` against the runtime pool; wired to `packages/db` later. */
  checkDatabase: CheckDatabase;
  /** `TRUSTED_PROXIES` entries (IPs or CIDR networks). */
  trustedProxies: readonly string[];
  /** Origin of `BASE_URL`; `Origin` of mutating `/api/*` requests must match it. */
  baseUrl?: string;
  /** Allowed content types per `/api` prefix, see `csrfGuard` (tests, tus from M7). */
  csrfContentTypes?: CsrfOptions['contentTypes'];
  /** Directory whose free space `/gesund` reports. */
  mediaDir: string;
  /** Value of `APP_VERSION`. */
  version: string;
  /** Directory with the built web app (index.html, assets/ ...). */
  webRoot: string;
  /** Overrides how the socket peer address is read (tests). */
  getRemoteAddress?: RemoteAddressGetter;
  /** Structured logger (access log and unexpected errors). Defaults to a silent one. */
  log?: Logger;
  /** Registers extra routes before the static catch-all (tests, later API modules). */
  configure?: (app: Hono<AppEnv>) => void;
  /**
   * True once the auth routes are registered by `configure` (`ACCOUNTS_ENABLED` and a complete
   * auth configuration). `/gesund` reports it so the web app only asks `/api/auth/me` on servers
   * that have it. Defaults to false; then `/api/auth/*` and `/api/admin/*` answer 503
   * `auth_unconfigured`.
   */
  accounts?: boolean;
  /** Overrides the database timeout of `/gesund` (tests). */
  databaseTimeoutMs?: number;
}

/** Largest body of `/api/auth/*` and `/api/admin/*` (ADR 0012). */
export const AUTH_BODY_LIMIT = 16 * 1024;

export type AppEnv = { Variables: ProxyVariables & RequestIdVariables & AppClientVariables };

/** Most specific matched route pattern that is not a bare wildcard, else the plain path. */
function routeLabel(c: Context): string {
  const patterns = matchedRoutes(c)
    .map((r) => r.path)
    .filter((p) => p !== '*' && p !== '/*');
  return patterns[patterns.length - 1] ?? c.req.path;
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const log = deps.log ?? silentLogger();
  // clientIpMiddleware stays although the access log omits the IP: M5 logs it deliberately for auth failures.

  app.use(requestIdMiddleware(deps.trustedProxies, deps.getRemoteAddress));
  app.use(securityHeaders());
  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    if (c.req.path !== '/gesund') {
      // Never the query string, headers or bodies (ADR 0009). The route pattern is
      // logged where Hono knows one; the catch-all falls back to the plain path.
      // From M5 on, routes with tokens in the path must be registered as patterns
      // (`/invite/:token`), never matched by the catch-all, or the token would be logged.
      log.info('request', {
        reqId: c.get('reqId'),
        method: c.req.method,
        route: routeLabel(c),
        status: c.res.status,
        ms: Date.now() - started,
      });
    }
  });
  app.use(
    clientIpMiddleware(deps.trustedProxies, deps.getRemoteAddress, () => {
      log.warn('proxy.untrusted_forwarded_for');
    }),
  );
  // The packaged app (ADR 0028). Before the CSRF guard, which lets its requests pass.
  const appClient = appClientMiddleware(deps.baseUrl);
  app.use('/gesund', appClient);
  app.use('/api/*', appClient);
  app.use(
    '/api/*',
    csrfGuard(deps.baseUrl, {
      contentTypes: { ...MEDIA_CSRF_CONTENT_TYPES, ...deps.csrfContentTypes },
    }),
  );
  app.use('/api/auth/*', jsonBodyLimit(AUTH_BODY_LIMIT));
  app.use('/api/admin/*', jsonBodyLimit(AUTH_BODY_LIMIT));

  app.get('/gesund', async (c) => {
    const report = await buildHealthReport({
      checkDatabase: deps.checkDatabase,
      mediaDir: deps.mediaDir,
      version: deps.version,
      ...(deps.databaseTimeoutMs === undefined
        ? {}
        : { databaseTimeoutMs: deps.databaseTimeoutMs }),
    });
    c.header('Cache-Control', 'no-store');
    return c.json(
      { ...report, accounts: deps.accounts ?? false },
      report.status === 'ok' ? 200 : 503,
    );
  });

  deps.configure?.(app);

  if (deps.accounts !== true) {
    // Accounts are off: answer clearly instead of a 404 (the web app asks /gesund first).
    // After `configure`, so routes registered there still win.
    app.all('/api/auth/*', (c) => c.json({ error: 'auth_unconfigured' }, 503));
    app.all('/api/admin', (c) => c.json({ error: 'auth_unconfigured' }, 503));
    app.all('/api/admin/*', (c) => c.json({ error: 'auth_unconfigured' }, 503));
  }

  // Machine endpoints of the connector: when it is off, a clear 404 instead of the web app.
  for (const path of [
    '/mcp',
    '/oauth/*',
    '/.well-known/oauth-protected-resource/*',
    '/.well-known/oauth-authorization-server/*',
  ]) {
    app.all(path, (c) => c.json({ error: 'not_found' }, 404));
  }

  app.all('/api', (c) => c.json({ error: 'not_found' }, 404));
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  app.all('*', staticHandler(deps.webRoot, deps.baseUrl));

  app.onError((err, c) => {
    const reqId = c.get('reqId') as string | undefined;
    log.error('unhandled request error', {
      reqId: reqId ?? null,
      method: c.req.method,
      route: routeLabel(c),
      err: redactDbError(err),
    });
    const failure = httpFailure(err);
    if (failure.retryAfter !== undefined) c.header('Retry-After', String(failure.retryAfter));
    return c.json({ error: failure.error, requestId: reqId ?? null }, failure.status);
  });

  return app;
}
