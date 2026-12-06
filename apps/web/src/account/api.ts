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
}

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
  | 'mail_unavailable'
  | 'auth_unconfigured';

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

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 8000;

async function call<T>(
  fetchFn: FetchLike,
  method: string,
  path: string,
  body?: unknown,
  expectJson = false,
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchFn(path, {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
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
  legal(page: LegalPage): Promise<ApiResult<{ markdown: string | null }>>;
}

/** Builds the client; `fetchFn` is injectable so tests run against a stub instead of a server. */
export function createAuthApi(fetchFn: FetchLike = (i, init) => fetch(i, init)): AuthApi {
  return {
    health: () => call(fetchFn, 'GET', '/gesund', undefined, true),
    me: () => call(fetchFn, 'GET', '/api/auth/me', undefined, true),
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
    legal: (page) => call(fetchFn, 'GET', `/api/legal/${page}`, undefined, true),
  };
}

/** Minimum password length, shared by the forms (the server enforces it too). */
export const MIN_PASSWORD_LENGTH = 7;
