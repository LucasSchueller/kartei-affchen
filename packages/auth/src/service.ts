import { APIError } from 'better-auth/api';
import { and, eq, ne } from 'drizzle-orm';
import { schema, type Db } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { CLIENT_IP_HEADER, createBetterAuth } from './better-auth.js';
import { ipRateKey } from './limits/ip.js';
import { RULES } from './limits/rules.js';
import { createAuthLimiter, type AuthLimiter } from './limits/store.js';
import { invitationContext, linkSink } from './context.js';
import {
  checkPasswordPolicy,
  createPasswordHasher,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PasswordBusyError,
  type PasswordHasher,
} from './password.js';

export interface AuthOptions {
  db: Db;
  baseUrl: string;
  secret: string;
  registrationMode: 'invite' | 'open';
  adminEmails: readonly string[];
  log: Logger;
  now?: () => Date;
  /** Delivers reset links by mail; `null` means no mail provider (nothing is sent). */
  sendResetLink?: ((to: { email: string; link: string }) => Promise<void>) | null;
  /** Replaceable in tests to observe hash calls. */
  hasher?: PasswordHasher;
}

export interface RequestMeta {
  clientIp: string;
  userAgent: string | null;
  cookie: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
}

export interface SessionView {
  id: string;
  createdAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
}

export type AuthErrorCode =
  | 'unauthorized'
  | 'invalid_credentials'
  | 'locked'
  | 'rate_limited'
  | 'invitation_invalid'
  | 'invitation_expired'
  | 'invitation_used'
  | 'email_taken'
  | 'weak_password'
  | 'token_invalid'
  | 'mail_unavailable'
  | 'validation'
  | 'not_found';

export type AuthResult<T> =
  | { ok: true; value: T; setCookie: string[] }
  | { ok: false; status: number; error: AuthErrorCode; retryAfterSeconds?: number };

/** Thrown for unexpected failures; carries no SQL, parameters or addresses. */
export class AuthInternalError extends Error {
  constructor() {
    super('auth: internal error');
    this.name = 'AuthInternalError';
  }
}

export interface AuthService {
  /**
   * Current session, or null. `setCookie` is non-empty when the sliding expiry renewed the cookie.
   * The values are complete `Set-Cookie` lines and may only be emitted as `Set-Cookie` response
   * headers, never in a body, a log line or a JSON field (they contain the session token).
   */
  me(meta: RequestMeta): Promise<{ user: AuthUser; sessionId: string; setCookie: string[] } | null>;
  signIn(
    input: { email: string; password: string },
    meta: RequestMeta,
  ): Promise<AuthResult<AuthUser>>;
  signOut(meta: RequestMeta): Promise<AuthResult<null>>;
  /**
   * Open registration only. With `registrationMode: 'invite'` it always answers
   * `invitation_invalid` until invitations exist (part b of K3).
   */
  register(
    input: { token?: string; email?: string; name: string; password: string },
    meta: RequestMeta,
  ): Promise<AuthResult<AuthUser>>;
  listSessions(meta: RequestMeta): Promise<AuthResult<SessionView[]>>;
  revokeSession(id: string, meta: RequestMeta): Promise<AuthResult<null>>;
  /** Ends all other sessions, or all including the current one. Takes effect at once. */
  revokeAll(includeCurrent: boolean, meta: RequestMeta): Promise<AuthResult<null>>;
  /** Ends all other sessions and starts a fresh one (new cookie). */
  changePassword(
    input: { currentPassword: string; newPassword: string },
    meta: RequestMeta,
  ): Promise<AuthResult<null>>;
  /** Always resolves; sends mail only when a mail sender is configured and the address exists. */
  forgotPassword(email: string): Promise<void>;
  /** Creates a reset link without sending it (admin and CLI); null for unknown addresses. */
  createResetLink(email: string): Promise<string | null>;
  resetPassword(input: { token: string; newPassword: string }): Promise<AuthResult<null>>;
  limiter: AuthLimiter;
}

const fail = (
  status: number,
  error: AuthErrorCode,
  retryAfterSeconds?: number,
): { ok: false; status: number; error: AuthErrorCode; retryAfterSeconds?: number } =>
  retryAfterSeconds === undefined
    ? { ok: false, status, error }
    : { ok: false, status, error, retryAfterSeconds };

const ok = <T>(value: T, setCookie: string[] = []): AuthResult<T> => ({
  ok: true,
  value,
  setCookie,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const normEmail = (email: string): string => email.trim().toLowerCase();

function toHeaders(meta: RequestMeta): Headers {
  const h = new Headers();
  if (meta.cookie) h.set('cookie', meta.cookie);
  if (meta.userAgent) h.set('user-agent', meta.userAgent);
  // Incoming forwarding headers never reach Better Auth, only the trusted address.
  h.set(CLIENT_IP_HEADER, meta.clientIp);
  return h;
}

const codeOf = (err: APIError): string => {
  const body = err.body as { code?: unknown } | undefined;
  return typeof body?.code === 'string' ? body.code : '';
};

export function createAuth(o: AuthOptions): AuthService {
  const { db, log } = o;
  const admins = new Set(o.adminEmails.map(normEmail));
  const hasher = o.hasher ?? createPasswordHasher();
  const limiter = createAuthLimiter({
    db,
    secret: o.secret,
    ...(o.now ? { now: o.now } : {}),
  });
  const auth = createBetterAuth({
    db,
    baseUrl: o.baseUrl,
    secret: o.secret,
    registrationMode: o.registrationMode,
    hasher,
    log,
    sendResetLink: o.sendResetLink ?? null,
    adminEmails: o.adminEmails.map(normEmail),
    onPasswordReset: async (user) => {
      await limiter.reset(user.email);
      await dropResetTokens(user.id);
    },
  });

  /** Open reset tokens are stored hashed with the user id as value; drop all of them. */
  async function dropResetTokens(userId: string): Promise<void> {
    await db.delete(schema.authVerification).where(eq(schema.authVerification.value, userId));
  }

  const toUser = (u: { id: string; email: string; name: string }): AuthUser => ({
    id: u.id,
    email: u.email,
    name: u.name,
    isAdmin: admins.has(normEmail(u.email)),
  });

  /** Runs `fn`; maps a busy hasher to 429 and hides internals of unexpected errors. */
  async function guarded<T>(fn: () => Promise<AuthResult<T>>): Promise<AuthResult<T>> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof PasswordBusyError) return fail(429, 'rate_limited', 5);
      if (err instanceof APIError) {
        if (codeOf(err) === 'HASHER_BUSY') return fail(429, 'rate_limited', 5);
      }
      // Drizzle errors carry SQL and parameters (addresses, hashes): log the type only.
      log.error('auth.unexpected', { name: err instanceof Error ? err.name : 'unknown' });
      throw new AuthInternalError();
    }
  }

  async function currentSession(meta: RequestMeta) {
    if (!meta.cookie) return null;
    const res = await auth.api.getSession({
      headers: toHeaders(meta),
      returnHeaders: true,
    });
    const body = res.response;
    if (!body) return null;
    return {
      user: toUser(body.user),
      sessionId: body.session.id,
      setCookie: res.headers.getSetCookie(),
    };
  }

  function logFailure(email: string, ip: string, event: string): void {
    // Only shortened HMACs, never the address or the IP (ADR 0012 section 4).
    log.warn(event, {
      subject: limiter.subject(email).slice(0, 16),
      ip: limiter.subject(ipRateKey(ip)).slice(0, 16),
    });
  }

  async function failedPassword(email: string, meta: RequestMeta): Promise<void> {
    await limiter.recordFailure(email);
    logFailure(email, meta.clientIp, 'auth.password_failed');
  }

  async function lockedOut(email: string, meta: RequestMeta) {
    const lock = await limiter.checkLock(email);
    if (lock.allowed) return null;
    logFailure(email, meta.clientIp, 'auth.locked');
    return fail(429, 'locked', lock.retryAfterSeconds);
  }

  const policyProblem = (password: string) =>
    checkPasswordPolicy(password) === null ? null : fail(422, 'weak_password');

  return {
    limiter,

    async me(meta) {
      try {
        return await currentSession(meta);
      } catch {
        log.error('auth.unexpected', { name: 'me' });
        throw new AuthInternalError();
      }
    },

    signIn(input, meta) {
      return guarded(async () => {
        const email = normEmail(input.email);
        const locked = await lockedOut(email, meta);
        if (locked) return locked;
        const length = [...input.password.normalize('NFC')].length;
        if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
          // Can never match a stored password; counts like any wrong password, costs no hash.
          await failedPassword(email, meta);
          return fail(401, 'invalid_credentials');
        }
        try {
          const res = await auth.api.signInEmail({
            body: { email, password: input.password },
            headers: toHeaders(meta),
            returnHeaders: true,
          });
          await limiter.reset(email);
          return ok(toUser(res.response.user), res.headers.getSetCookie());
        } catch (err) {
          if (err instanceof APIError && err.statusCode === 401) {
            await failedPassword(email, meta);
            return fail(401, 'invalid_credentials');
          }
          if (err instanceof APIError && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(422, 'validation');
          }
          throw err;
        }
      });
    },

    signOut(meta) {
      return guarded(async () => {
        if (!(await currentSession(meta))) return fail(401, 'unauthorized');
        try {
          const res = await auth.api.signOut({ headers: toHeaders(meta), returnHeaders: true });
          return ok(null, res.headers.getSetCookie());
        } catch (err) {
          // Without a valid session there is nothing to end.
          if (err instanceof APIError) return fail(401, 'unauthorized');
          throw err;
        }
      });
    },

    register(input, meta) {
      return guarded(async () => {
        if (o.registrationMode === 'invite' || !input.email) {
          return fail(410, 'invitation_invalid');
        }
        const email = normEmail(input.email);
        // Admin addresses are never open for self registration (ADR 0012 section 5).
        const inv = invitationContext.getStore();
        if (admins.has(email) && inv?.email !== email) return fail(410, 'invitation_invalid');
        const weak = policyProblem(input.password);
        if (weak) return weak;
        try {
          const res = await auth.api.signUpEmail({
            body: { email, name: input.name, password: input.password },
            headers: toHeaders(meta),
            returnHeaders: true,
          });
          return ok(toUser(res.response.user), res.headers.getSetCookie());
        } catch (err) {
          if (err instanceof APIError && codeOf(err).startsWith('USER_ALREADY_EXISTS')) {
            return fail(409, 'email_taken');
          }
          if (err instanceof APIError && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(422, 'validation');
          }
          throw err;
        }
      });
    },

    listSessions(meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        const rows = await db
          .select()
          .from(schema.authSession)
          .where(eq(schema.authSession.userId, me.user.id));
        const views = rows
          .filter((r) => r.expiresAt.getTime() > Date.now())
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((r): SessionView => ({
            id: r.id,
            createdAt: r.createdAt.toISOString(),
            expiresAt: r.expiresAt.toISOString(),
            ipAddress: r.ipAddress,
            userAgent: r.userAgent,
            current: r.id === me.sessionId,
          }));
        return ok(views, me.setCookie);
      });
    },

    revokeSession(id, meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        if (!UUID.test(id)) return fail(400, 'validation');
        if (id === me.sessionId) return fail(422, 'validation');
        // Only the caller's own sessions; Better Auth has no secondary storage here, so the
        // row is the single source of truth and the delete takes effect at once.
        const deleted = await db
          .delete(schema.authSession)
          .where(and(eq(schema.authSession.id, id), eq(schema.authSession.userId, me.user.id)))
          .returning({ id: schema.authSession.id });
        if (deleted.length === 0) return fail(404, 'not_found');
        return ok(null, me.setCookie);
      });
    },

    revokeAll(includeCurrent, meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        if (!includeCurrent) {
          await db
            .delete(schema.authSession)
            .where(
              and(
                eq(schema.authSession.userId, me.user.id),
                ne(schema.authSession.id, me.sessionId),
              ),
            );
          return ok(null, me.setCookie);
        }
        // Sign out first so the response clears the cookie, then drop whatever is left.
        const res = await auth.api.signOut({ headers: toHeaders(meta), returnHeaders: true });
        await db.delete(schema.authSession).where(eq(schema.authSession.userId, me.user.id));
        return ok(null, res.headers.getSetCookie());
      });
    },

    changePassword(input, meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        const locked = await lockedOut(me.user.email, meta);
        if (locked) return locked;
        const weak = policyProblem(input.newPassword);
        if (weak) return weak;
        try {
          const res = await auth.api.changePassword({
            body: {
              currentPassword: input.currentPassword,
              newPassword: input.newPassword,
              revokeOtherSessions: true,
            },
            headers: toHeaders(meta),
            returnHeaders: true,
          });
          await limiter.reset(me.user.email);
          await dropResetTokens(me.user.id);
          return ok(null, res.headers.getSetCookie());
        } catch (err) {
          if (err instanceof APIError && codeOf(err) === 'INVALID_PASSWORD') {
            await failedPassword(me.user.email, meta);
            return fail(401, 'invalid_credentials');
          }
          if (err instanceof APIError && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(422, 'validation');
          }
          throw err;
        }
      });
    },

    async forgotPassword(rawEmail) {
      const email = normEmail(rawEmail);
      try {
        // Without a mail sender nothing can be delivered; the admin creates links instead.
        if (!o.sendResetLink) return;
        const hit = await limiter.hit(RULES.forgotAccount, email);
        if (!hit.allowed) return;
        await auth.api.requestPasswordReset({ body: { email } });
      } catch {
        // The answer must not reveal anything; only the type of failure is logged.
        log.error('auth.unexpected', { name: 'forgotPassword' });
      }
    },

    async createResetLink(rawEmail) {
      const email = normEmail(rawEmail);
      try {
        const sink = { link: null as string | null };
        await linkSink.run(sink, () => auth.api.requestPasswordReset({ body: { email } }));
        return sink.link;
      } catch {
        log.error('auth.unexpected', { name: 'createResetLink' });
        throw new AuthInternalError();
      }
    },

    resetPassword(input) {
      return guarded(async () => {
        const weak = policyProblem(input.newPassword);
        if (weak) return weak;
        try {
          await auth.api.resetPassword({
            body: { token: input.token, newPassword: input.newPassword },
          });
          return ok(null);
        } catch (err) {
          if (err instanceof APIError && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(410, 'token_invalid');
          }
          throw err;
        }
      });
    },
  };
}
