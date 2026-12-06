import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { newId } from '@kartei/core';
import { schema, type Db } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { invitationContext, linkSink } from './context.js';
import { PASSWORD_MAX, PASSWORD_MIN, PasswordBusyError, type PasswordHasher } from './password.js';
import { withHashedSessionTokens } from './session-token-hash.js';

/** Header used to pass the trusted client IP into Better Auth (ADR 0012 section 4). */
export const CLIENT_IP_HEADER = 'x-kartei-client-ip';
export const SESSION_SECONDS = 60 * 24 * 60 * 60;
export const RESET_TOKEN_SECONDS = 30 * 60;

export interface BetterAuthConfig {
  db: Db;
  baseUrl: string;
  secret: string;
  registrationMode: 'invite' | 'open';
  hasher: PasswordHasher;
  log: Logger;
  /** Delivers a reset link (mail). Not called while a link sink is active. */
  sendResetLink: ((to: { email: string; link: string }) => Promise<void>) | null;
  /** Called after a successful password reset. */
  onPasswordReset: (user: { id: string; email: string }) => Promise<void>;
  /** Lower-case addresses that need an invitation even in `open` mode. */
  adminEmails: readonly string[];
  /** Account deletion hooks (ADR 0012 section 6). */
  beforeDelete?: (user: { id: string; email: string }) => Promise<void>;
  afterDelete?: (user: { id: string; email: string }) => Promise<void>;
}

/** The link users open: the token sits in the fragment, so no proxy log or server sees it. */
export function resetLink(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/passwort-neu#t=${token}`;
}

/** A busy hasher must end as 429, not as a 500 inside Better Auth. */
function busy(): APIError {
  return new APIError('TOO_MANY_REQUESTS', { code: 'HASHER_BUSY', message: 'busy' });
}

export function createBetterAuth(c: BetterAuthConfig) {
  const secure = c.baseUrl.startsWith('https:');
  return betterAuth({
    appName: 'Kartei-Affchen',
    baseURL: c.baseUrl,
    // Only the server API is used, the HTTP handler is never mounted (ADR 0012 section 1).
    basePath: '/api/auth/ba',
    secret: c.secret,
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    // Table keys match the Better Auth model names, the SQL names are set in packages/db.
    database: (options: BetterAuthOptions) =>
      withHashedSessionTokens(
        drizzleAdapter(c.db, { provider: 'pg', schema: schema.authSchema, transaction: true })(
          options,
        ),
      ),
    // Never hand SQL, parameters or hashes to the logger: message only.
    logger: {
      level: 'warn',
      log: (level, message) => {
        if (level === 'error') c.log.error('auth.better_auth', { message: String(message) });
        else if (level === 'warn') c.log.warn('auth.better_auth', { message: String(message) });
      },
    },
    advanced: {
      cookiePrefix: 'kartei',
      useSecureCookies: secure,
      database: { generateId: () => newId() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    session: {
      expiresIn: SESSION_SECONDS,
      updateAge: 24 * 60 * 60,
      cookieCache: { enabled: false },
    },
    verification: { storeIdentifier: 'hashed' },
    user: {
      changeEmail: { enabled: false },
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await c.beforeDelete?.({ id: user.id, email: user.email });
        },
        afterDelete: async (user) => {
          await c.afterDelete?.({ id: user.id, email: user.email });
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      resetPasswordTokenExpiresIn: RESET_TOKEN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: async (password) => {
          try {
            return await c.hasher.hash(password);
          } catch (err) {
            if (err instanceof PasswordBusyError) throw busy();
            throw err;
          }
        },
        verify: async ({ hash, password }) => {
          try {
            return await c.hasher.verify(hash, password);
          } catch (err) {
            if (err instanceof PasswordBusyError) throw busy();
            throw err;
          }
        },
      },
      sendResetPassword: ({ user, token }) => {
        const link = resetLink(c.baseUrl, token);
        const sink = linkSink.getStore();
        if (sink) {
          sink.link = link;
          return Promise.resolve();
        }
        // Not awaited: the answer time must not reveal whether an account exists.
        if (c.sendResetLink) {
          c.sendResetLink({ email: user.email, link }).catch(() => {
            c.log.error('auth.mail_failed', { kind: 'reset' });
          });
        }
        return Promise.resolve();
      },
      onPasswordReset: async ({ user }) => {
        await c.onPasswordReset({ id: user.id, email: user.email });
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Gatekeeper for every way a user can come into existence (ADR 0012 section 5).
          before: (user) => {
            const inv = invitationContext.getStore();
            const invited = inv !== undefined && inv.email === user.email;
            const needsInvitation =
              c.registrationMode === 'invite' || c.adminEmails.includes(user.email);
            if (!needsInvitation) return Promise.resolve({ data: user });
            if (!invited) return Promise.resolve(false as const);
            return Promise.resolve({ data: { ...user, emailVerified: true } });
          },
        },
      },
    },
  });
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
