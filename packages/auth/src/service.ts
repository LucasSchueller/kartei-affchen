import { APIError } from 'better-auth/api';
import { and, eq, lt, ne, or, sql } from 'drizzle-orm';
import { schema, type Db, type Tx } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { CLIENT_IP_HEADER, createBetterAuth } from './better-auth.js';
import { ipRateKey } from './limits/ip.js';
import { RULES } from './limits/rules.js';
import { createAuthLimiter, type AuthLimiter } from './limits/store.js';
import { invitationContext, linkSink } from './context.js';
import { createAccountDeletion } from './account-deletion.js';
import {
  createInvitationStore,
  invitationLink,
  type InvitationProblem,
  type InvitationView,
} from './invitations.js';
import type { Mailer } from './mail/mailer.js';
import { invitationMail, resetMail } from './mail/templates.js';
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
  /** Directory with one media folder per user id (`MEDIA_DIR`). */
  mediaDir: string;
  /** Mail provider; without one (`null` or disabled) the admin gets copyable links. */
  mailer?: Mailer | null;
  /** Overrides the reset mail built from `mailer`; `null` means nothing is sent. */
  sendResetLink?: ((to: { email: string; link: string }) => Promise<void>) | null;
  /** Replaceable in tests to fail the removal of media folders. */
  removeMediaDir?: (dir: string) => Promise<void>;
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
  /** Last renewal of the sliding expiry (`auth_session.updated_at`). */
  lastActiveAt: string;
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

export interface MaintenanceReport {
  /** True when another instance holds the maintenance lock. */
  skipped: boolean;
  sessions: number;
  verifications: number;
  rateLimits: number;
  lockouts: number;
  invitations: number;
  media: number;
}

export interface InvitationOutcome {
  invitation: InvitationView;
  /** Copyable link; null when the mail went out (the link is then not shown). */
  link: string | null;
  mailed: boolean;
}

export interface AdminUserView {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  /** Number of unexpired sessions. */
  sessions: number;
  lastActiveAt: string | null;
  locked: boolean;
}

export interface AdminService {
  listUsers(): Promise<AdminUserView[]>;
  /**
   * Reset link for an account: mailed if a mail sender exists (then `link` is null). Null if
   * unknown, `'forbidden'` for admin accounts (those are reset with the command line only).
   * Admin actions are logged with `{ actorId, targetId }` (null actor: command line), never
   * addresses, links or tokens.
   */
  resetLinkFor(
    id: string,
    actorId: string | null,
  ): Promise<{ link: string | null; mailed: boolean } | 'forbidden' | null>;
  /** Ends all sessions of the account; false if it does not exist. */
  revokeUserSessions(id: string, actorId: string | null): Promise<boolean>;
  /** Lifts the sign-in lock of the account (by id or address); false if it does not exist. */
  unlockUser(target: { id: string } | { email: string }, actorId: string | null): Promise<boolean>;
  listInvitations(): Promise<InvitationView[]>;
  createInvitation(email: string, createdBy: string | null): Promise<AuthResult<InvitationOutcome>>;
  renewInvitation(id: string, actorId?: string | null): Promise<AuthResult<InvitationOutcome>>;
  /** False when the invitation does not exist or is already used or revoked. */
  revokeInvitation(id: string, actorId?: string | null): Promise<boolean>;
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
   * With `token` the account is created for the invitation's address (`email` is ignored).
   * Without it only `registrationMode: 'open'` works, and never for admin addresses.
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
  /** Changes the display name (1 to 100 characters). The address cannot be changed in M5. */
  updateProfile(name: string, meta: RequestMeta): Promise<AuthResult<AuthUser>>;
  /** Always resolves; sends mail only when a mail sender is configured and the address exists. */
  forgotPassword(email: string): Promise<void>;
  /** Creates a reset link without sending it (admin and CLI); null for unknown addresses. */
  createResetLink(email: string): Promise<string | null>;
  resetPassword(input: { token: string; newPassword: string }): Promise<AuthResult<null>>;
  checkInvitation(token: string): Promise<AuthResult<{ email: string; expiresAt: string }>>;
  /** Deletes the account after a password check; the wrong password counts for the lock. */
  deleteAccount(password: string, meta: RequestMeta): Promise<AuthResult<null>>;
  admin: AdminService;
  /** Cleanup and media removal for deleted accounts; safe to call from several instances. */
  maintenance(): Promise<MaintenanceReport>;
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
// NFC first, so composed and decomposed spellings of one address are the same account.
const normEmail = (email: string): string => email.normalize('NFC').trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAINTENANCE_LOCK = 727100002;
const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_INVITATIONS_AFTER_DAYS = 30;

function toHeaders(meta: RequestMeta): Headers {
  const h = new Headers();
  if (meta.cookie) h.set('cookie', meta.cookie);
  if (meta.userAgent) h.set('user-agent', meta.userAgent);
  // Incoming forwarding headers never reach Better Auth, only the trusted address.
  h.set(CLIENT_IP_HEADER, meta.clientIp);
  return h;
}

interface ApiErrorLike {
  statusCode: number;
  body?: unknown;
}

/**
 * Better Auth's input validation throws an error class from its router library, which is not
 * `instanceof` the exported `APIError`; recognise both by shape.
 */
const isApiError = (err: unknown): err is ApiErrorLike =>
  err instanceof APIError ||
  (err instanceof Error &&
    err.name === 'APIError' &&
    'statusCode' in err &&
    typeof err.statusCode === 'number');

const codeOf = (err: ApiErrorLike): string => {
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
  const now = o.now ?? (() => new Date());
  const mailer = o.mailer?.enabled ? o.mailer : null;
  const sendResetLink =
    o.sendResetLink !== undefined
      ? o.sendResetLink
      : mailer
        ? ({ email, link }: { email: string; link: string }) =>
            mailer.send({ to: email, ...resetMail(link) })
        : null;
  const invitations = createInvitationStore({ db, now });
  const deletion = createAccountDeletion({
    db,
    mediaDir: o.mediaDir,
    log,
    now,
    forgetLock: (email) => limiter.reset(email),
    ...(o.removeMediaDir ? { removeDir: o.removeMediaDir } : {}),
  });
  const auth = createBetterAuth({
    db,
    baseUrl: o.baseUrl,
    secret: o.secret,
    registrationMode: o.registrationMode,
    hasher,
    log,
    sendResetLink,
    beforeDelete: (user) => deletion.before(user),
    afterDelete: (user) => deletion.after({ id: user.id, email: normEmail(user.email) }),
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
      if (isApiError(err)) {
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

  /** Creates an account; in `invite` mode only inside an invitation context. */
  async function createAccount(
    input: { email?: string; name: string; password: string },
    meta: RequestMeta,
  ): Promise<AuthResult<AuthUser>> {
    const inv = invitationContext.getStore();
    if (!inv && (o.registrationMode === 'invite' || !input.email)) {
      return fail(410, 'invitation_invalid');
    }
    const email = normEmail(input.email ?? inv?.email ?? '');
    // Admin addresses are never open for self registration (ADR 0012 section 5).
    if (admins.has(email) && inv?.email !== email) return fail(410, 'invitation_invalid');
    const weak = policyProblem(input.password);
    if (weak) return weak;
    if (/\p{Cc}/u.test(input.name)) return fail(422, 'validation');
    try {
      const res = await auth.api.signUpEmail({
        body: { email, name: input.name, password: input.password },
        headers: toHeaders(meta),
        returnHeaders: true,
      });
      return ok(toUser(res.response.user), res.headers.getSetCookie());
    } catch (err) {
      if (isApiError(err) && codeOf(err).startsWith('USER_ALREADY_EXISTS')) {
        return fail(409, 'email_taken');
      }
      if (isApiError(err) && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
        return fail(422, 'validation');
      }
      throw err;
    }
  }

  const invitationFailure = (problem: InvitationProblem) => fail(410, problem);

  /** Mails the link when possible; a failed mail falls back to showing the link to the admin. */
  async function deliverInvitation(
    invitation: InvitationView,
    token: string,
  ): Promise<AuthResult<InvitationOutcome>> {
    const link = invitationLink(o.baseUrl, token);
    if (mailer) {
      try {
        await mailer.send({ to: invitation.email, ...invitationMail(link) });
        return ok({ invitation, link: null, mailed: true });
      } catch {
        log.error('auth.mail_failed', { kind: 'invitation' });
      }
    }
    return ok({ invitation, link, mailed: false });
  }

  async function findUser(
    target: { id: string } | { email: string },
  ): Promise<{ id: string; email: string } | null> {
    if ('id' in target && !UUID.test(target.id)) return null;
    const rows = await db
      .select({ id: schema.authUser.id, email: schema.authUser.email })
      .from(schema.authUser)
      .where(
        'id' in target
          ? eq(schema.authUser.id, target.id)
          : eq(schema.authUser.email, normEmail(target.email)),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  const admin: AdminService = {
    async listUsers() {
      const users = await db
        .select({
          id: schema.authUser.id,
          email: schema.authUser.email,
          name: schema.authUser.name,
          createdAt: schema.authUser.createdAt,
        })
        .from(schema.authUser)
        .orderBy(schema.authUser.createdAt);
      const t = now();
      const stats = await db
        .select({
          userId: schema.authSession.userId,
          sessions: sql<number>`count(*)::int`,
          lastActiveAt: sql<Date | null>`max(${schema.authSession.updatedAt})`,
        })
        .from(schema.authSession)
        .where(sql`${schema.authSession.expiresAt} > ${t.toISOString()}::timestamptz`)
        .groupBy(schema.authSession.userId);
      const byUser = new Map(stats.map((r) => [r.userId, r]));
      return Promise.all(
        users.map(async (u) => {
          const st = byUser.get(u.id);
          return {
            id: u.id,
            email: u.email,
            name: u.name,
            createdAt: u.createdAt.toISOString(),
            sessions: st?.sessions ?? 0,
            lastActiveAt: st?.lastActiveAt ? new Date(st.lastActiveAt).toISOString() : null,
            locked: !(await limiter.checkLock(u.email)).allowed,
          };
        }),
      );
    },

    async resetLinkFor(id, actorId) {
      const user = await findUser({ id });
      if (!user) return null;
      if (admins.has(normEmail(user.email))) return 'forbidden';
      log.info('admin.reset_link', { actorId, targetId: user.id });
      const link = await service.createResetLink(user.email);
      if (link === null) return null;
      if (sendResetLink) {
        try {
          await sendResetLink({ email: user.email, link });
          return { link: null, mailed: true };
        } catch {
          log.error('auth.mail_failed', { kind: 'reset' });
        }
      }
      return { link, mailed: false };
    },

    async revokeUserSessions(id, actorId) {
      const user = await findUser({ id });
      if (!user) return false;
      log.info('admin.revoke_sessions', { actorId, targetId: user.id });
      await db.delete(schema.authSession).where(eq(schema.authSession.userId, user.id));
      return true;
    },

    async unlockUser(target, actorId) {
      const user = await findUser(target);
      if (!user) return false;
      log.info('admin.unlock', { actorId, targetId: user.id });
      await limiter.reset(user.email);
      return true;
    },

    listInvitations: () => invitations.list(),

    createInvitation(rawEmail, createdBy) {
      return guarded(async () => {
        const email = normEmail(rawEmail);
        if (email.length > 254 || !EMAIL.test(email)) return fail(422, 'validation');
        const created = await invitations.create(email, createdBy);
        if (created === 'taken') return fail(409, 'email_taken');
        log.info('admin.invitation_create', {
          actorId: createdBy,
          targetId: created.invitation.id,
        });
        return deliverInvitation(created.invitation, created.token);
      });
    },

    renewInvitation(id, actorId) {
      return guarded(async () => {
        if (!UUID.test(id)) return fail(404, 'not_found');
        const renewed = await invitations.renew(id);
        if (renewed === 'not_found') return fail(404, 'not_found');
        if (renewed === 'used') return fail(410, 'invitation_used');
        if (renewed === 'revoked') return fail(410, 'invitation_invalid');
        if (renewed === 'taken') return fail(409, 'email_taken');
        log.info('admin.invitation_renew', {
          actorId: actorId ?? null,
          targetId: renewed.invitation.id,
        });
        return deliverInvitation(renewed.invitation, renewed.token);
      });
    },

    async revokeInvitation(id, actorId) {
      const revoked = UUID.test(id) && (await invitations.revoke(id));
      if (revoked) log.info('admin.invitation_revoke', { actorId: actorId ?? null, targetId: id });
      return revoked;
    },
  };

  async function purge(db: Tx): Promise<Omit<MaintenanceReport, 'skipped' | 'media'>> {
    const t = now();
    const ago = (days: number): Date => new Date(t.getTime() - days * DAY_MS);
    const sessions = await db
      .delete(schema.authSession)
      .where(lt(schema.authSession.expiresAt, t))
      .returning({ id: schema.authSession.id });
    const verifications = await db
      .delete(schema.authVerification)
      .where(lt(schema.authVerification.expiresAt, t))
      .returning({ id: schema.authVerification.id });
    const rateLimits = await db
      .delete(schema.authRateLimit)
      .where(lt(schema.authRateLimit.windowStart, ago(1)))
      .returning({ key: schema.authRateLimit.key });
    const lockouts = await db
      .delete(schema.authLockout)
      .where(
        and(
          lt(schema.authLockout.lastFailureAt, ago(1)),
          or(sql`${schema.authLockout.lockedUntil} IS NULL`, lt(schema.authLockout.lockedUntil, t)),
        ),
      )
      .returning({ subject: schema.authLockout.subject });
    const cutoff = ago(PURGE_INVITATIONS_AFTER_DAYS);
    const oldInvitations = await db
      .delete(schema.authInvitation)
      .where(
        sql`LEAST(${schema.authInvitation.expiresAt},
                  COALESCE(${schema.authInvitation.usedAt}, ${schema.authInvitation.expiresAt}),
                  COALESCE(${schema.authInvitation.revokedAt}, ${schema.authInvitation.expiresAt}))
            < ${cutoff.toISOString()}::timestamptz`,
      )
      .returning({ id: schema.authInvitation.id });
    return {
      sessions: sessions.length,
      verifications: verifications.length,
      rateLimits: rateLimits.length,
      lockouts: lockouts.length,
      invitations: oldInvitations.length,
    };
  }

  const service: AuthService = {
    limiter,
    admin,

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
          if (isApiError(err) && err.statusCode === 401) {
            await failedPassword(email, meta);
            return fail(401, 'invalid_credentials');
          }
          if (isApiError(err) && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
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
          if (isApiError(err)) return fail(401, 'unauthorized');
          throw err;
        }
      });
    },

    register(input, meta) {
      return guarded(async () => {
        if (input.token === undefined) return createAccount(input, meta);
        const claimed = await invitations.claim(input.token);
        if (typeof claimed === 'string') return invitationFailure(claimed);
        // The address comes from the invitation, whatever was typed into the form.
        const res = await invitationContext.run(
          { invitationId: claimed.id, email: claimed.email },
          async () => {
            try {
              return await createAccount({ ...input, email: claimed.email }, meta);
            } catch (err) {
              await invitations.release(claimed.id);
              throw err;
            }
          },
        );
        if (!res.ok) {
          // The invitation stays usable after a weak password or a clash.
          await invitations.release(claimed.id);
          return res;
        }
        await invitations.complete(claimed.id, res.value.id);
        return res;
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
            lastActiveAt: r.updatedAt.toISOString(),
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
          if (isApiError(err) && codeOf(err) === 'INVALID_PASSWORD') {
            await failedPassword(me.user.email, meta);
            return fail(401, 'invalid_credentials');
          }
          if (isApiError(err) && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(422, 'validation');
          }
          throw err;
        }
      });
    },

    updateProfile(rawName, meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        const name = rawName.normalize('NFC').trim();
        if (name === '' || [...name].length > 100 || /\p{Cc}/u.test(name)) {
          return fail(422, 'validation');
        }
        await db
          .update(schema.authUser)
          .set({ name, updatedAt: now() })
          .where(eq(schema.authUser.id, me.user.id));
        return ok({ ...me.user, name }, me.setCookie);
      });
    },

    async forgotPassword(rawEmail) {
      const email = normEmail(rawEmail);
      try {
        // Without a mail sender nothing can be delivered; the admin creates links instead.
        if (!sendResetLink) return;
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
          if (isApiError(err) && err.statusCode === 400 && codeOf(err) !== 'HASHER_BUSY') {
            return fail(410, 'token_invalid');
          }
          throw err;
        }
      });
    },

    checkInvitation(token) {
      return guarded(async () => {
        const res = await invitations.check(token);
        return typeof res === 'string' ? invitationFailure(res) : ok(res);
      });
    },

    deleteAccount(password, meta) {
      return guarded(async () => {
        const me = await currentSession(meta);
        if (!me) return fail(401, 'unauthorized');
        const locked = await lockedOut(me.user.email, meta);
        if (locked) return locked;
        const length = [...password.normalize('NFC')].length;
        if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
          await failedPassword(me.user.email, meta);
          return fail(401, 'invalid_credentials');
        }
        try {
          const res = await auth.api.deleteUser({
            body: { password },
            headers: toHeaders(meta),
            returnHeaders: true,
          });
          return ok(null, res.headers.getSetCookie());
        } catch (err) {
          if (isApiError(err) && codeOf(err) === 'INVALID_PASSWORD') {
            await failedPassword(me.user.email, meta);
            return fail(401, 'invalid_credentials');
          }
          throw err;
        }
      });
    },

    async maintenance() {
      const empty = {
        sessions: 0,
        verifications: 0,
        rateLimits: 0,
        lockouts: 0,
        invitations: 0,
        media: 0,
      };
      try {
        // The lock covers only the database part, on this one connection. Removing media
        // folders happens afterwards: it is idempotent, so a parallel run does no harm.
        const purged = await db.transaction(async (tx) => {
          const res = await tx.execute<{ locked: boolean }>(
            sql`SELECT pg_try_advisory_xact_lock(${MAINTENANCE_LOCK}) AS locked`,
          );
          return res.rows[0]?.locked ? await purge(tx) : null;
        });
        if (!purged) return { skipped: true, ...empty };
        return { skipped: false, ...purged, media: await deletion.sweepMedia() };
      } catch (err) {
        log.error('auth.maintenance_failed', { name: err instanceof Error ? err.name : 'unknown' });
        throw new AuthInternalError();
      }
    },
  };
  return service;
}
