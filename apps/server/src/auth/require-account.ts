import type { AuthUser } from '@kartei/auth';
import { SYNC_ACCOUNT_HEADER } from '@kartei/sync-protocol';
import type { MiddlewareHandler } from 'hono';

/**
 * Binds a sync or media request to the account the client expects (ADR 0017 section 10).
 * Must run after `requireUser`. A tab that kept an old account in memory while the cookie
 * switched to another user gets 409 `accountMismatch` before anything is read or written.
 */
export function requireAccountHeader(): MiddlewareHandler {
  return async (c, next) => {
    const expected = c.req.header(SYNC_ACCOUNT_HEADER);
    if (expected === undefined || expected === '') {
      return c.json({ error: 'accountHeaderRequired' }, 400);
    }
    const user = (c as unknown as { get(k: 'user'): AuthUser }).get('user');
    if (expected.toLowerCase() !== user.id.toLowerCase()) {
      return c.json({ error: 'accountMismatch' }, 409);
    }
    return next();
  };
}
