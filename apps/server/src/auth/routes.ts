import { RULES, type AuthResult, type AuthService } from '@kartei/auth';
import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { describeDevice } from './device.js';
import { ipLimit } from './limits.js';
import { requestMeta } from './meta.js';

export interface AuthRoutesOptions {
  registrationMode: 'invite' | 'open';
  /** True if a mail provider is configured (`SMTP_URL`). */
  mail: boolean;
  /** True if the connector for Claude is on (`CONNECTOR_ENABLED`); the app then offers it. */
  connector?: boolean;
}

/** What the web app may learn before signing in (`GET /api/auth/meta`, ADR 0020 section 1). */
function serverInfo(auth: AuthService, options: AuthRoutesOptions) {
  return {
    registrationMode: options.registrationMode,
    mail: options.mail,
    google: auth.googleEnabled,
    passkeys: true,
    connector: options.connector ?? false,
    appLogin: true,
  };
}

const email = z.string().max(254);
const password = z.string().max(1024);
const token = z.string().min(1).max(512);
// No control characters (newlines, NUL ...): the name ends up in mails and lists.
const name = z
  .string()
  .max(400)
  .refine((s) => !/\p{Cc}/u.test(s));

const bodies = {
  signIn: z.strictObject({ email, password }),
  token: z.strictObject({ token }),
  register: z
    .strictObject({
      token: token.optional(),
      email: email.optional(),
      name,
      password,
    })
    .refine((b) => b.token !== undefined || b.email !== undefined),
  revokeAll: z.strictObject({ includeCurrent: z.boolean() }),
  change: z.strictObject({ currentPassword: password, newPassword: password }),
  forgot: z.strictObject({ email }),
  reset: z.strictObject({ token, newPassword: password }),
  profile: z.strictObject({ name }),
  deleteAccount: z.strictObject({ password: password.optional() }),
  googleStart: z.strictObject({
    mode: z.enum(['signIn', 'register', 'link']),
    invitationToken: token.optional(),
    returnTo: z.string().max(200).optional(),
  }),
  passkeyRename: z.strictObject({ id: z.string().max(64), name: z.string().max(400) }),
  passkeyDelete: z.strictObject({ id: z.string().max(64) }),
  setPassword: z.strictObject({ newPassword: password }),
  reauth: z.strictObject({ password }),
  appCode: z.strictObject({ challenge: token, fresh: z.boolean().optional() }),
  appSession: z.strictObject({ code: token, verifier: token, account: z.uuid().optional() }),
} as const;

type Ctx = Context<AppEnv>;

/** Which IP rule counts a request; every route without its own rule uses `auth_ip`. */
function ruleFor(path: string, method: string) {
  // Status reads run on every app start and tab focus; a shared IP (school, family) must not
  // lock them out. They reveal nothing an attacker could guess.
  if (method === 'GET' && (path.endsWith('/auth/me') || path.endsWith('/auth/meta'))) {
    return RULES.authReadIp;
  }
  if (path.endsWith('/sign-in')) return RULES.signInIp;
  if (path.endsWith('/register') || path.endsWith('/invitation/check')) return RULES.registerIp;
  if (path.endsWith('/password/forgot')) return RULES.forgotIp;
  // Passkey sign-in counts like a password sign-in, per IP; failures never count for the
  // account lock (there is no address to guess).
  if (path.endsWith('/ba/passkey/verify-authentication')) return RULES.signInIp;
  if (path.includes('/ba/passkey/generate-')) return RULES.passkeyOptionsIp;
  if (path.endsWith('/google/start')) return RULES.googleStartIp;
  if (path.endsWith('/app/session')) return RULES.appLoginIp;
  return RULES.authIp;
}

/** Parses the JSON body with a schema; null means 422 `validation`. */
export async function parse<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S> | null> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return null;
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const invalid = (c: Ctx) => c.json({ error: 'validation' }, 422);

/** `Set-Cookie` lines hold the session token: they only ever go into response headers. */
function setCookies(c: Ctx, lines: readonly string[]): void {
  for (const line of lines) c.header('Set-Cookie', line, { append: true });
}

/** Answers a service result: error JSON with `Retry-After`, or `onOk` with the cookies set. */
export function answer<T>(
  c: Ctx,
  result: AuthResult<T>,
  onOk: (value: T) => Response,
): Response | Promise<Response> {
  if (!result.ok) {
    if (result.retryAfterSeconds !== undefined) {
      c.header('Retry-After', String(result.retryAfterSeconds));
    }
    return c.json(
      {
        error: result.error,
        ...(result.retryAfterSeconds === undefined
          ? {}
          : { retryAfterSeconds: result.retryAfterSeconds }),
      },
      result.status as ContentfulStatusCode,
    );
  }
  setCookies(c, result.setCookie);
  return onOk(result.value);
}

export const noContent = (c: Ctx) => c.body(null, 204);

/** `/api/auth/*` (docs/konten.md). Registered only when accounts are switched on. */
export function createAuthRoutes(auth: AuthService, options: AuthRoutesOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath('/api/auth');

  app.use('*', ipLimit(auth, ruleFor));

  app.get('/me', async (c) => {
    const me = await auth.me(requestMeta(c));
    if (me) setCookies(c, me.setCookie);
    return c.json({
      user: me?.user ?? null,
      server: serverInfo(auth, options),
    });
  });

  app.get('/meta', (c) => c.json(serverInfo(auth, options)));

  // Better Auth behind a positive list; everything else under /ba/ is 404 (ADR 0020 section 2).
  app.all('/ba/*', (c) => auth.handleBa(c.req.raw, requestMeta(c)));

  app.post('/sign-in', async (c) => {
    const b = await parse(c, bodies.signIn);
    if (!b) return invalid(c);
    return answer(c, await auth.signIn(b, requestMeta(c)), (user) => c.json({ user }));
  });

  app.post('/sign-out', async (c) =>
    answer(c, await auth.signOut(requestMeta(c)), () => noContent(c)),
  );

  app.post('/invitation/check', async (c) => {
    const b = await parse(c, bodies.token);
    if (!b) return invalid(c);
    return answer(c, await auth.checkInvitation(b.token), (v) => c.json(v));
  });

  app.post('/register', async (c) => {
    const b = await parse(c, bodies.register);
    if (!b) return invalid(c);
    const input = {
      name: b.name,
      password: b.password,
      ...(b.token === undefined ? {} : { token: b.token }),
      ...(b.email === undefined ? {} : { email: b.email }),
    };
    return answer(c, await auth.register(input, requestMeta(c)), (user) => c.json({ user }, 201));
  });

  app.get('/sessions', async (c) =>
    answer(c, await auth.listSessions(requestMeta(c)), (sessions) =>
      c.json({
        sessions: sessions.map((s) => ({
          id: s.id,
          createdAt: s.createdAt,
          lastActiveAt: s.lastActiveAt,
          expiresAt: s.expiresAt,
          device: describeDevice(s.userAgent),
          current: s.current,
        })),
      }),
    ),
  );

  // Registered before `/sessions/:id` so that "revoke-all" is not taken for an id.
  app.post('/sessions/revoke-all', async (c) => {
    const b = await parse(c, bodies.revokeAll);
    if (!b) return invalid(c);
    return answer(c, await auth.revokeAll(b.includeCurrent, requestMeta(c)), () => noContent(c));
  });

  app.delete('/sessions/:id', async (c) =>
    answer(c, await auth.revokeSession(c.req.param('id'), requestMeta(c)), () => noContent(c)),
  );

  app.post('/password/change', async (c) => {
    const b = await parse(c, bodies.change);
    if (!b) return invalid(c);
    return answer(c, await auth.changePassword(b, requestMeta(c)), () => noContent(c));
  });

  app.post('/password/forgot', async (c) => {
    const b = await parse(c, bodies.forgot);
    if (!b) return invalid(c);
    // Not awaited: the answer must not depend on whether the address exists or the mail is slow.
    // `forgotPassword` never rejects.
    void auth.forgotPassword(b.email);
    return c.body(null, 202);
  });

  app.post('/password/reset', async (c) => {
    const b = await parse(c, bodies.reset);
    if (!b) return invalid(c);
    return answer(c, await auth.resetPassword(b), () => noContent(c));
  });

  app.patch('/profile', async (c) => {
    const b = await parse(c, bodies.profile);
    if (!b) return invalid(c);
    return answer(c, await auth.updateProfile(b.name, requestMeta(c)), (user) => c.json({ user }));
  });

  app.post('/delete-account', async (c) => {
    const b = await parse(c, bodies.deleteAccount);
    if (!b) return invalid(c);
    return answer(c, await auth.deleteAccount(b.password, requestMeta(c)), () => noContent(c));
  });

  app.post('/google/start', async (c) => {
    const b = await parse(c, bodies.googleStart);
    if (!b) return invalid(c);
    const input = {
      mode: b.mode,
      ...(b.invitationToken === undefined ? {} : { invitationToken: b.invitationToken }),
      ...(b.returnTo === undefined ? {} : { returnTo: b.returnTo }),
    };
    return answer(c, await auth.googleStart(input, requestMeta(c)), (v) => c.json({ url: v.url }));
  });

  app.post('/google/unlink', async (c) =>
    answer(c, await auth.unlinkGoogle(requestMeta(c)), () => noContent(c)),
  );

  app.get('/methods', async (c) =>
    answer(c, await auth.methods(requestMeta(c)), (methods) => c.json(methods)),
  );

  app.post('/passkeys/rename', async (c) => {
    const b = await parse(c, bodies.passkeyRename);
    if (!b) return invalid(c);
    return answer(c, await auth.renamePasskey(b.id, b.name, requestMeta(c)), () => noContent(c));
  });

  app.post('/passkeys/delete', async (c) => {
    const b = await parse(c, bodies.passkeyDelete);
    if (!b) return invalid(c);
    return answer(c, await auth.deletePasskey(b.id, requestMeta(c)), () => noContent(c));
  });

  app.post('/password/set', async (c) => {
    const b = await parse(c, bodies.setPassword);
    if (!b) return invalid(c);
    return answer(c, await auth.setPassword(b.newPassword, requestMeta(c)), () => noContent(c));
  });

  app.post('/reauth', async (c) => {
    const b = await parse(c, bodies.reauth);
    if (!b) return invalid(c);
    return answer(c, await auth.reauth(b.password, requestMeta(c)), (user) => c.json({ user }));
  });

  // Sign-in of the packaged app through the browser (ADR 0033): the browser makes a code for its
  // session, the app redeems it. Each side only gets its own half.
  app.post('/app/code', async (c) => {
    if (c.get('appClient')) return c.json({ error: 'not_found' }, 404);
    const b = await parse(c, bodies.appCode);
    if (!b) return invalid(c);
    const input = { challenge: b.challenge, fresh: b.fresh ?? false };
    return answer(c, await auth.appLoginCode(input, requestMeta(c)), (v) => c.json(v));
  });

  app.post('/app/session', async (c) => {
    if (!c.get('appClient')) return c.json({ error: 'not_found' }, 404);
    const b = await parse(c, bodies.appSession);
    if (!b) return invalid(c);
    return answer(c, await auth.appLogin(b, requestMeta(c)), (user) => c.json({ user }));
  });

  return app;
}
