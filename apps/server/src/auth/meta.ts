import type { RequestMeta } from '@kartei/auth';
import type { AppClientVariables } from '../app-client.js';

/** What {@link requestMeta} reads; every Hono context of this app satisfies it. */
interface MetaSource {
  req: { header(name: string): string | undefined };
  get(key: 'clientIp'): string;
  get(key: 'appClient'): AppClientVariables['appClient'];
}

/** Request facts for the auth service; the address is the one resolved via `TRUSTED_PROXIES`. */
export function requestMeta(c: MetaSource): RequestMeta {
  const app = c.get('appClient');
  return {
    clientIp: c.get('clientIp'),
    userAgent: c.req.header('user-agent') ?? null,
    // The packaged app sends its session as a bearer token (ADR 0028).
    cookie: app ? app.cookie : (c.req.header('cookie') ?? null),
  };
}
