import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { APP_SESSION_HEADER, appClientMiddleware, type AppClientVariables } from './app-client.js';
import { requestMeta } from './auth/meta.js';
import { csrfGuard } from './security.js';

const BASE = 'https://kartei.example.org';
const APP = 'https://localhost';
const COOKIE = '__Secure-kartei.session_token';

function build(setCookie?: string) {
  const app = new Hono<{ Variables: AppClientVariables & { clientIp: string } }>();
  app.use(async (c, next) => {
    c.set('clientIp', '192.0.2.1');
    await next();
  });
  app.use('/api/*', appClientMiddleware(BASE));
  app.use('/api/*', csrfGuard(BASE));
  app.all('/api/*', (c) => {
    if (setCookie) c.header('Set-Cookie', setCookie);
    return c.json({ cookie: requestMeta(c).cookie });
  });
  return app;
}
const cookieSeen = async (res: Response) =>
  ((await res.json()) as { cookie: string | null }).cookie;

describe('appClientMiddleware', () => {
  it('turns the bearer token of the app into the session and ignores its cookies', async () => {
    const res = await build().request('/api/x', {
      headers: { origin: APP, authorization: 'Bearer abc.d%2Fe%3D', cookie: `${COOKIE}=stolen` },
    });
    expect(await cookieSeen(res)).toBe(`${COOKIE}=abc.d%2Fe%3D`);
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('never uses a cookie sent from an app origin, nor a token that smuggles a second cookie', async () => {
    const app = build();
    const ambient = await app.request('/api/x', {
      headers: { origin: APP, cookie: `${COOKIE}=victim` },
    });
    expect(await cookieSeen(ambient)).toBeNull();
    const smuggled = await app.request('/api/x', {
      headers: { origin: APP, authorization: 'Bearer a; other=b' },
    });
    expect(await cookieSeen(smuggled)).toBeNull();
  });

  it('returns a new session in the header and never as a cookie', async () => {
    const res = await build(`${COOKIE}=new.token; Max-Age=5184000; Path=/; HttpOnly`).request(
      '/api/x',
      {
        method: 'POST',
        headers: { origin: APP, 'content-type': 'application/json' },
        body: '{}',
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get(APP_SESSION_HEADER)).toBe('new.token');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('reports the end of a session', async () => {
    const res = await build(`${COOKIE}=; Max-Age=0; Path=/`).request('/api/x', {
      headers: { origin: APP },
    });
    expect(res.headers.get(APP_SESSION_HEADER)).toBe('none');
  });

  it('answers the preflight of the app only', async () => {
    const preflight = (origin: string) =>
      build().request('/api/sync/push', {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST' },
      });
    const ok = await preflight('capacitor://localhost');
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-headers')).toContain('X-Sync-Account');
    expect(
      (await preflight('https://evil.example')).headers.get('access-control-allow-origin'),
    ).toBe(null);
  });

  it('leaves browsers alone: cookies work, bearer is no session, other origins stay blocked', async () => {
    const app = build(`${COOKIE}=new; Path=/`);
    const web = await app.request('/api/x', {
      headers: { origin: BASE, cookie: `${COOKIE}=mine`, authorization: 'Bearer other' },
    });
    expect(await cookieSeen(web)).toBe(`${COOKIE}=mine`);
    expect(web.headers.getSetCookie()).toHaveLength(1);
    expect(web.headers.get(APP_SESSION_HEADER)).toBeNull();
    const evil = await app.request('/api/x', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: '{}',
    });
    expect(evil.status).toBe(403);
  });

  it('keeps the browser-only endpoints of Better Auth closed', async () => {
    const res = await build().request('/api/auth/ba/passkey/generate-authenticate-options', {
      headers: { origin: APP },
    });
    expect(res.status).toBe(404);
  });
});
