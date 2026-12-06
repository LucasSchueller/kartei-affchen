import type { RequestMeta } from '@kartei/auth';

/** What {@link requestMeta} reads; every Hono context of this app satisfies it. */
interface MetaSource {
  req: { header(name: string): string | undefined };
  get(key: 'clientIp'): string;
}

/** Request facts for the auth service; the address is the one resolved via `TRUSTED_PROXIES`. */
export function requestMeta(c: MetaSource): RequestMeta {
  return {
    clientIp: c.get('clientIp'),
    userAgent: c.req.header('user-agent') ?? null,
    cookie: c.req.header('cookie') ?? null,
  };
}
