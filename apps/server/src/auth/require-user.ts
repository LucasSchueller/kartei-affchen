import type { AuthService, AuthUser } from '@kartei/auth';
import { withUser, type Db, type Tx } from '@kartei/db';
import type { Context, MiddlewareHandler } from 'hono';
import type { ProxyVariables } from '../proxy.js';
import { requestMeta } from './meta.js';

export type AuthVariables = { user: AuthUser; sessionId: string };
type Env = { Variables: ProxyVariables & AuthVariables };

/** Needs a valid session cookie, else 401 `unauthorized`. A renewed cookie is passed on. */
export function requireUser(auth: Pick<AuthService, 'me'>): MiddlewareHandler<Env> {
  return async (c, next) => {
    const me = await auth.me(requestMeta(c));
    if (!me) return c.json({ error: 'unauthorized' }, 401);
    c.set('user', me.user);
    c.set('sessionId', me.sessionId);
    // Complete Set-Cookie lines (they hold the session token): headers only.
    for (const line of me.setCookie) c.header('Set-Cookie', line, { append: true });
    return next();
  };
}

/** Like {@link requireUser}, plus 403 `forbidden` for non-admins (`ADMIN_EMAILS`). */
export function requireAdmin(auth: Pick<AuthService, 'me'>): MiddlewareHandler<Env> {
  const user = requireUser(auth);
  return async (c, next) => {
    let denied = false;
    const res = await user(c, async () => {
      if (!c.get('user').isAdmin) {
        denied = true;
        return;
      }
      await next();
    });
    if (res instanceof Response) return res;
    return denied ? c.json({ error: 'forbidden' }, 403) : undefined;
  };
}

/**
 * The only way for user routes to reach user data: runs `fn` in a transaction with
 * `app.user_id` set, so row level security shows only this user's rows.
 */
export function userTx<T>(
  c: Context<{ Variables: AuthVariables }>,
  db: Db,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return withUser(db, c.get('user').id, fn);
}
