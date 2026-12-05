import type { Logger } from '@kartei/log';
import { Hono } from 'hono';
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
  /** Overrides the database timeout of `/gesund` (tests). */
  databaseTimeoutMs?: number;
}

export type AppEnv = { Variables: ProxyVariables & RequestIdVariables };

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const log = deps.log ?? silentLogger();

  app.use(requestIdMiddleware(deps.trustedProxies, deps.getRemoteAddress));
  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (c.req.path !== '/gesund') {
      // Never the query string, headers or bodies (ADR 0009).
      log.info('request', {
        reqId: c.get('reqId'),
        method: c.req.method,
        route: c.req.path,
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

  app.all('/api', (c) => c.json({ error: 'not_found' }, 404));
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  app.all('*', staticHandler(deps.webRoot));

  app.onError((err, c) => {
    const reqId = c.get('reqId') as string | undefined;
    log.error('unhandled request error', {
      reqId: reqId ?? null,
      method: c.req.method,
      route: c.req.path,
      err,
    });
    return c.json({ error: 'internal_error', requestId: reqId ?? null }, 500);
  });

  return app;
}
