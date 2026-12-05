import type { Logger } from '@kartei/log';
import { Hono, type Context } from 'hono';
import { matchedRoutes } from 'hono/route';
import { buildHealthReport, type CheckDatabase } from './health.js';
import { clientIpMiddleware, type ProxyVariables, type RemoteAddressGetter } from './proxy.js';
import { silentLogger } from './logging.js';
import { requestIdMiddleware, type RequestIdVariables } from './request-id.js';
import { staticHandler } from './static.js';

export interface AppDeps {
  /** `SELECT 1` against the runtime pool; wired to `packages/db` later. */
  checkDatabase: CheckDatabase;
  /** `TRUSTED_PROXIES` entries (IPs or CIDR networks). */
  trustedProxies: readonly string[];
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
  /** Overrides the database timeout of `/gesund` (tests). */
  databaseTimeoutMs?: number;
}

export type AppEnv = { Variables: ProxyVariables & RequestIdVariables };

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
  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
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
  app.use(clientIpMiddleware(deps.trustedProxies, deps.getRemoteAddress));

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
    return c.json(report, report.status === 'ok' ? 200 : 503);
  });

  deps.configure?.(app);

  app.all('/api', (c) => c.json({ error: 'not_found' }, 404));
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  app.all('*', staticHandler(deps.webRoot));

  app.onError((err, c) => {
    const reqId = c.get('reqId') as string | undefined;
    log.error('unhandled request error', {
      reqId: reqId ?? null,
      method: c.req.method,
      route: routeLabel(c),
      err,
    });
    return c.json({ error: 'internal_error', requestId: reqId ?? null }, 500);
  });

  return app;
}
