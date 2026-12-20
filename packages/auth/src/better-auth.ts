import { passkey } from '@better-auth/passkey';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { newId } from '@kartei/core';
import { schema, type Db } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { invitationContext, linkSink, oauthCallbackContext } from './context.js';
import { PASSWORD_MAX, PASSWORD_MIN, PasswordBusyError, type PasswordHasher } from './password.js';
import { withHashedSessionTokens } from './session-token-hash.js';

/** Header used to pass the trusted client IP into Better Auth (ADR 0012 section 4). */
export const CLIENT_IP_HEADER = 'x-kartei-client-ip';
export const SESSION_SECONDS = 60 * 24 * 60 * 60;
export const RESET_TOKEN_SECONDS = 30 * 60;
/** A session this young counts as freshly signed in (ADR 0020 section 4). */
export const FRESH_SECONDS = 10 * 60;
const TOKEN_FIELDS = [
  'accessToken',
  'refreshToken',
  'idToken',
  'accessTokenExpiresAt',
  'refreshTokenExpiresAt',
] as const;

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
  /** Google sign-in; `null` or missing switches it off (ADR 0020 section 1). */
  google?: { clientId: string; clientSecret: string } | null;
  /** Claims an open invitation by id (conditional UPDATE); false if somebody else won. */
  claimInvitation?: (id: string) => Promise<boolean>;
  /** Records the account that used a claimed invitation. */
  completeInvitation?: (id: string, userId: string) => Promise<void>;
  /** Google was linked to an existing account (not on registration). */
  onGoogleLinked?: (userId: string) => void;
}

/** Error for the Google callback: Better Auth turns `code` into `?error=<code>` on the error URL. */
const callbackError = (code: string): APIError =>
  new APIError('FORBIDDEN', { code, message: code });

/** Google tokens are never kept: the app uses no Google service (ADR 0020 section 3). */
function withoutTokens<T extends object>(account: T): T {
  const out = { ...account } as Record<string, unknown>;
  for (const f of TOKEN_FIELDS) if (out[f] !== undefined && out[f] !== null) out[f] = null;
  return out as T;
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
  const base = new URL(c.baseUrl);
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
      freshAge: FRESH_SECONDS,
      updateAge: 24 * 60 * 60,
      cookieCache: { enabled: false },
    },
    verification: { storeIdentifier: 'hashed' },
    plugins: [
      passkey({
        rpID: base.hostname,
        rpName: 'Kartei-Äffchen',
        origin: base.origin,
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      }),
    ],
    socialProviders: c.google
      ? {
          google: {
            clientId: c.google.clientId,
            clientSecret: c.google.clientSecret,
            prompt: 'select_account',
            includeGrantedScopes: false,
          },
        }
      : {},
    account: {
      // No `trustedProviders`: linking then needs Google to report the address as verified, and
      // `requireLocalEmailVerified` (default) needs the local address confirmed (ADR 0020 section 3).
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        allowDifferentEmails: false,
        // Our own route enforces "at least one sign-in method" (LAST_METHOD) before unlinking.
        allowUnlinkingAll: true,
      },
    },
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
          before: async (user) => {
            const flow = oauthCallbackContext.getStore();
            if (flow) {
              // Google: always an invitation for this very address, confirmed by Google.
              const inv = flow.invitation;
              if (!inv) throw callbackError('invitation_required');
              if (user.email.toLowerCase() !== inv.email) {
                throw callbackError('invitation_email_mismatch');
              }
              if (user.emailVerified !== true) throw callbackError('email_not_verified');
              if (!c.claimInvitation || !(await c.claimInvitation(inv.invitationId))) {
                throw callbackError('invitation_invalid');
              }
              flow.claimedId = inv.invitationId;
              return { data: { ...user, emailVerified: true, image: null } };
            }
            const inv = invitationContext.getStore();
            const invited = inv !== undefined && inv.email === user.email;
            const needsInvitation =
              c.registrationMode === 'invite' || c.adminEmails.includes(user.email);
            if (!needsInvitation) return { data: user };
            if (!invited) return false as const;
            return { data: { ...user, emailVerified: true } };
          },
          after: (user) => {
            const flow = oauthCallbackContext.getStore();
            if (flow?.claimedId) {
              flow.registered = true;
              flow.pendingUserId = user.id;
            }
            return Promise.resolve();
          },
        },
      },
      account: {
        create: {
          before: (account) => Promise.resolve({ data: withoutTokens(account) }),
          after: async (account) => {
            const flow = oauthCallbackContext.getStore();
            // The invitation counts as used only once the account row exists too.
            if (flow?.claimedId && flow.pendingUserId === account.userId) {
              await c.completeInvitation?.(flow.claimedId, account.userId);
              flow.userId = account.userId;
            }
            if (account.providerId === 'google' && flow && !flow.registered) {
              c.onGoogleLinked?.(account.userId);
            }
          },
        },
        update: {
          before: (account) => Promise.resolve({ data: withoutTokens(account) }),
        },
      },
    },
  });
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
