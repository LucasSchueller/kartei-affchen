import { Hono } from 'hono';
import { buildHealthReport, type CheckDatabase } from './health.js';
import { clientIpMiddleware, type ProxyVariables, type RemoteAddressGetter } from './proxy.js';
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
  /** Called after each request except `/gesund`. */
  accessLog?: (line: string) => void;
  /** Receives unexpected errors (message and stack only, no headers). Defaults to console.error. */
  errorLog?: (message: string) => void;
  /** Overrides the database timeout of `/gesund` (tests). */
  databaseTimeoutMs?: number;
}

export type AppEnv = { Variables: ProxyVariables };

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (deps.accessLog && c.req.path !== '/gesund') {
      deps.accessLog(
        `${c.get('clientIp')} ${c.req.method} ${JSON.stringify(c.req.path)} ${String(c.res.status)} ${String(Date.now() - started)}ms`,
      );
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
    const text = err instanceof Error ? (err.stack ?? err.message) : 'non-error thrown';
    const line = `unhandled error on ${c.req.method} ${JSON.stringify(c.req.path)}: ${text}`;
    (deps.errorLog ?? console.error)(line);
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
