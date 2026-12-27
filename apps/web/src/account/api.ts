import { createConnectorApi, type ConnectorApi } from '../connector/api';
import { logger } from '../errors/logger';
import { serverFetch } from '../platform/serverFetch';
import { IS_APP } from '../platform/shell';
/** Typed fetch client for `/api/auth/*` (contract: docs/plan/m5.md, ADR 0012 section 8). */

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
}

export interface ServerInfo {
  registrationMode: 'invite' | 'open';
  mail: boolean;
  /** Google sign-in is configured on the server (ADR 0020). Absent on older servers. */
  google?: boolean;
  /** The server accepts passkeys. Absent on older servers. */
  passkeys?: boolean;
  /** The connector for Claude is on (ADR 0029). Absent on older servers. */
  connector?: boolean;
  /** The packaged app can sign in through the browser (ADR 0033). Absent on older servers. */
  appLogin?: boolean;
}

export interface PasskeyView {
  id: string;
  name: string;
  createdAt: string;
  deviceType: string;
  backedUp: boolean;
}

/** `GET /api/auth/methods`: every way this account can sign in. */
export interface MethodsView {
  password: boolean;
  google: { linked: boolean; email?: string };
  passkeys: PasskeyView[];
}

export type GoogleMode = 'signIn' | 'register' | 'link';

export interface SessionDevice {
  browser: string | null;
  system: string | null;
}

export interface SessionView {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  device: SessionDevice;
  current: boolean;
}

export type InvitationStatus = 'open' | 'used' | 'expired' | 'revoked';

export interface InvitationView {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  status: InvitationStatus;
}

/** `link` is `null` when the server mailed the invitation or reset link itself. */
export interface InvitationIssued {
  invitation: InvitationView;
  link: string | null;
  mailed: boolean;
}

export interface AdminUserView {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  sessions: number;
  lastActiveAt: string | null;
  locked: boolean;
}

export type LegalPage = 'impressum' | 'datenschutz';

export type AuthErrorCode =
  | 'accountMismatch'
  | 'already_decided'
  | 'unauthorized'
  | 'forbidden'
  | 'csrf'
  | 'validation'
  | 'invalid_credentials'
  | 'locked'
  | 'rate_limited'
  | 'invitation_invalid'
  | 'invitation_expired'
  | 'invitation_used'
  | 'email_taken'
  | 'weak_password'
  | 'token_invalid'
  | 'account_mismatch'
  | 'mail_unavailable'
  | 'auth_unconfigured'
  | 'REAUTH_REQUIRED'
  | 'LAST_METHOD'
  | 'password_set'
  | 'not_found'
  /** The server runs but its database does not (503); it passes. */
  | 'unavailable';

/** Outcome of a call: success, a server answer with an error, or no answer at all (offline). */
export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      kind: 'http';
      status: number;
      error: AuthErrorCode | 'unknown';
      retryAfterSeconds?: number;
    }
  | { ok: false; kind: 'network' };

/** Server trouble that passes (5xx), unlike a definite answer such as "no accounts here". */
export const isOutage = (r: ApiResult<unknown>): boolean =>
  !r.ok && r.kind === 'http' && r.status >= 500 && r.error !== 'auth_unconfigured';

/** Route without the ids of sessions, users and invitations. */
const routeOf = (path: string): string =>
  path.replace(/\/(sessions|users|invitations|connections|proposals)\/[^/]+/, '/$1/:id');

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 8000;
const BA = '/api/auth/ba';

async function call<T>(
  fetchFn: FetchLike,
  method: string,
  path: string,
  body?: unknown,
  expectJson = false,
  headers: Readonly<Record<string, string>> = {},
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchFn(path, {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers: {
        ...headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.ok) {
      // A host without auth routes answers unknown paths with index.html (200): reachable, but no accounts.
      if (expectJson && (json === null || typeof json !== 'object')) {
        return { ok: false, kind: 'http', status: response.status, error: 'auth_unconfigured' };
      }
      return { ok: true, data: json as T };
    }
    const rec = (json ?? {}) as { error?: unknown; retryAfterSeconds?: unknown };
    if (response.status >= 500 && rec.error !== 'auth_unconfigured') {
      logger.warn('server error', {
        method,
        route: routeOf(path),
        status: response.status,
        requestId: response.headers.get('X-Request-Id'),
      });
    }
    return {
      ok: false,
      kind: 'http',
      status: response.status,
      error: typeof rec.error === 'string' ? (rec.error as AuthErrorCode) : 'unknown',
      ...(typeof rec.retryAfterSeconds === 'number'
        ? { retryAfterSeconds: rec.retryAfterSeconds }
        : {}),
    };
  } catch {
    // fetch rejects when the server is unreachable or the request timed out: that is "offline", not an error.
    return { ok: false, kind: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export interface AuthApi {
  /** `/gesund`: does this server offer accounts? Asked before `/api/auth/me` (no 404 noise). */
  health(): Promise<ApiResult<{ accounts?: boolean }>>;
  me(): Promise<ApiResult<{ user: AuthUser | null; server: ServerInfo }>>;
  signIn(email: string, password: string): Promise<ApiResult<{ user: AuthUser }>>;
  signOut(): Promise<ApiResult<null>>;
  checkInvitation(token: string): Promise<ApiResult<{ email: string; expiresAt: string }>>;
  register(token: string, name: string, password: string): Promise<ApiResult<{ user: AuthUser }>>;
  forgotPassword(email: string): Promise<ApiResult<null>>;
  resetPassword(token: string, newPassword: string): Promise<ApiResult<null>>;
  sessions(): Promise<ApiResult<{ sessions: SessionView[] }>>;
  revokeSession(id: string): Promise<ApiResult<null>>;
  revokeAllSessions(includeCurrent: boolean): Promise<ApiResult<null>>;
  changePassword(currentPassword: string, newPassword: string): Promise<ApiResult<null>>;
  updateProfile(name: string): Promise<ApiResult<{ user: AuthUser }>>;
  deleteAccount(password: string): Promise<ApiResult<null>>;
  /** `GET /api/auth/meta`: what the server offers (Google, passkeys). */
  meta(): Promise<ApiResult<ServerInfo>>;
  methods(): Promise<ApiResult<MethodsView>>;
  renamePasskey(id: string, name: string): Promise<ApiResult<null>>;
  deletePasskey(id: string): Promise<ApiResult<null>>;
  /** Returns the address Google's sign-in page lives at; the caller navigates there. */
  googleStart(input: {
    mode: GoogleMode;
    invitationToken?: string;
    returnTo?: string;
  }): Promise<ApiResult<{ url: string }>>;
  googleUnlink(): Promise<ApiResult<null>>;
  /** For accounts without a password (created through Google or a passkey). */
  setPassword(newPassword: string): Promise<ApiResult<null>>;
  /** Confirms the password and gets a fresh session (answer to `403 REAUTH_REQUIRED`). */
  reauth(password: string): Promise<ApiResult<{ user: AuthUser }>>;
  /** Browser side of the app sign-in: one-time code for the app that made `challenge` (ADR 0033). */
  appCode(challenge: string, fresh: boolean): Promise<ApiResult<{ code: string }>>;
  /** App side: redeems the code for a session of its own, with `account` only for that account. */
  appSession(
    code: string,
    verifier: string,
    account: string | null,
  ): Promise<ApiResult<{ user: AuthUser }>>;
  /** WebAuthn steps (request and answer of the browser's ceremony, ADR 0020 section 2). */
  passkeyRegisterOptions(): Promise<ApiResult<unknown>>;
  passkeyVerifyRegistration(response: unknown, name: string | null): Promise<ApiResult<unknown>>;
  passkeyAuthOptions(): Promise<ApiResult<unknown>>;
  passkeyVerifyAuthentication(response: unknown): Promise<ApiResult<unknown>>;
  /** Admin area (`/api/admin/*`, contract in docs/plan/m5.md). */
  admin: {
    invitations(): Promise<ApiResult<{ invitations: InvitationView[] }>>;
    invite(email: string): Promise<ApiResult<InvitationIssued>>;
    renewInvitation(id: string): Promise<ApiResult<InvitationIssued>>;
    revokeInvitation(id: string): Promise<ApiResult<null>>;
    users(): Promise<ApiResult<{ users: AdminUserView[] }>>;
    resetLink(id: string): Promise<ApiResult<{ link: string | null; mailed: boolean }>>;
    revokeUserSessions(id: string): Promise<ApiResult<null>>;
    unlock(id: string): Promise<ApiResult<null>>;
  };
  connector: ConnectorApi;
  legal(page: LegalPage): Promise<ApiResult<{ markdown: string | null }>>;
}

/** The packaged app reaches Google and passkeys only through the browser (`appLogin`, ADR 0033). */
const offered = (server: ServerInfo): ServerInfo =>
  IS_APP ? { ...server, google: false, passkeys: false } : server;

/** Builds the client; `fetchFn` is injectable so tests run against a stub instead of a server. */
export function createAuthApi(fetchFn: FetchLike = serverFetch): AuthApi {
  return {
    health: () => call(fetchFn, 'GET', '/gesund', undefined, true),
    me: async () => {
      const r = await call<{ user: AuthUser | null; server: ServerInfo }>(
        fetchFn,
        'GET',
        '/api/auth/me',
        undefined,
        true,
      );
      return r.ok ? { ok: true, data: { ...r.data, server: offered(r.data.server) } } : r;
    },
    signIn: (email, password) =>
      call(fetchFn, 'POST', '/api/auth/sign-in', { email, password }, true),
    signOut: () => call(fetchFn, 'POST', '/api/auth/sign-out'),
    checkInvitation: (token) =>
      call(fetchFn, 'POST', '/api/auth/invitation/check', { token }, true),
    register: (token, name, password) =>
      call(fetchFn, 'POST', '/api/auth/register', { token, name, password }, true),
    forgotPassword: (email) => call(fetchFn, 'POST', '/api/auth/password/forgot', { email }),
    resetPassword: (token, newPassword) =>
      call(fetchFn, 'POST', '/api/auth/password/reset', { token, newPassword }),
    sessions: () => call(fetchFn, 'GET', '/api/auth/sessions', undefined, true),
    revokeSession: (id) => call(fetchFn, 'DELETE', `/api/auth/sessions/${encodeURIComponent(id)}`),
    revokeAllSessions: (includeCurrent) =>
      call(fetchFn, 'POST', '/api/auth/sessions/revoke-all', { includeCurrent }),
    changePassword: (currentPassword, newPassword) =>
      call(fetchFn, 'POST', '/api/auth/password/change', { currentPassword, newPassword }),
    updateProfile: (name) => call(fetchFn, 'PATCH', '/api/auth/profile', { name }, true),
    deleteAccount: (password) => call(fetchFn, 'POST', '/api/auth/delete-account', { password }),
    meta: async () => {
      const r = await call<ServerInfo>(fetchFn, 'GET', '/api/auth/meta', undefined, true);
      return r.ok ? { ok: true, data: offered(r.data) } : r;
    },
    methods: () => call(fetchFn, 'GET', '/api/auth/methods', undefined, true),
    renamePasskey: (id, name) => call(fetchFn, 'POST', '/api/auth/passkeys/rename', { id, name }),
    deletePasskey: (id) => call(fetchFn, 'POST', '/api/auth/passkeys/delete', { id }),
    googleStart: (input) => call(fetchFn, 'POST', '/api/auth/google/start', input, true),
    googleUnlink: () => call(fetchFn, 'POST', '/api/auth/google/unlink'),
    setPassword: (newPassword) => call(fetchFn, 'POST', '/api/auth/password/set', { newPassword }),
    reauth: (password) => call(fetchFn, 'POST', '/api/auth/reauth', { password }, true),
    appCode: (challenge, fresh) =>
      call(fetchFn, 'POST', '/api/auth/app/code', { challenge, fresh }, true),
    appSession: (code, verifier, account) =>
      call(
        fetchFn,
        'POST',
        '/api/auth/app/session',
        { code, verifier, ...(account === null ? {} : { account }) },
        true,
      ),
    passkeyRegisterOptions: () =>
      call(fetchFn, 'GET', `${BA}/passkey/generate-register-options`, undefined, true),
    passkeyVerifyRegistration: (response, name) =>
      call(
        fetchFn,
        'POST',
        `${BA}/passkey/verify-registration`,
        name === null ? { response } : { response, name },
        true,
      ),
    passkeyAuthOptions: () =>
      call(fetchFn, 'GET', `${BA}/passkey/generate-authenticate-options`, undefined, true),
    passkeyVerifyAuthentication: (response) =>
      call(fetchFn, 'POST', `${BA}/passkey/verify-authentication`, { response }, true),
    admin: {
      invitations: () => call(fetchFn, 'GET', '/api/admin/invitations', undefined, true),
      invite: (email) => call(fetchFn, 'POST', '/api/admin/invitations', { email }, true),
      renewInvitation: (id) =>
        call(
          fetchFn,
          'POST',
          `/api/admin/invitations/${encodeURIComponent(id)}/renew`,
          undefined,
          true,
        ),
      revokeInvitation: (id) =>
        call(fetchFn, 'DELETE', `/api/admin/invitations/${encodeURIComponent(id)}`),
      users: () => call(fetchFn, 'GET', '/api/admin/users', undefined, true),
      resetLink: (id) =>
        call(
          fetchFn,
          'POST',
          `/api/admin/users/${encodeURIComponent(id)}/reset-link`,
          undefined,
          true,
        ),
      revokeUserSessions: (id) =>
        call(fetchFn, 'POST', `/api/admin/users/${encodeURIComponent(id)}/revoke-sessions`),
      unlock: (id) => call(fetchFn, 'POST', `/api/admin/users/${encodeURIComponent(id)}/unlock`),
    },
    connector: createConnectorApi((method, path, options) =>
      call(fetchFn, method, path, options?.body, options?.expectJson, options?.headers),
    ),
    legal: (page) => call(fetchFn, 'GET', `/api/legal/${page}`, undefined, true),
  };
}

/** Minimum password length, shared by the forms (the server enforces it too). */
export const MIN_PASSWORD_LENGTH = 7;
