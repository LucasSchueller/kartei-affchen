export const packageName = '@kartei/auth';

export { deriveKey, hmacHex, type KeyPurpose } from './crypto.js';
export {
  ARGON2_PARAMS,
  checkPasswordPolicy,
  createPasswordHasher,
  PasswordBusyError,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type Argon2Params,
  type HashCore,
  type PasswordHasher,
  type PasswordProblem,
} from './password.js';
export { isCommonPassword } from './common-passwords.js';
export {
  applyFailure,
  EMPTY_LOCK,
  LOCK_POLICY,
  lockRemaining,
  type LockPolicy,
  type LockState,
} from './limits/policy.js';
export { ipRateKey } from './limits/ip.js';
export { RULES, type LimitResult, type LimitRule } from './limits/rules.js';
export { createAuthLimiter, type AuthLimiter } from './limits/store.js';
export {
  AuthInternalError,
  createAuth,
  safeReturnTo,
  type AdminService,
  type AdminUserView,
  type AuthErrorCode,
  type AuthOptions,
  type AuthResult,
  type AuthService,
  type AuthUser,
  type GoogleStartInput,
  type InvitationOutcome,
  type MethodsView,
  type PasskeyView,
  type MaintenanceReport,
  type RequestMeta,
  type SessionView,
} from './service.js';
export {
  invitationContext,
  linkSink,
  oauthCallbackContext,
  type InvitationContext,
  type LinkSink,
  type OAuthCallbackContext,
} from './context.js';
export { BA_ALLOWED, BA_BASE_PATH } from './ba-handler.js';
export { FRESH_SECONDS } from './better-auth.js';
export {
  OAUTH_COOKIE,
  signOAuthCookie,
  verifyOAuthCookie,
  type OAuthCookieData,
} from './oauth-cookie.js';
export { createSmtpMailer, type MailMessage, type Mailer } from './mail/mailer.js';
export type { InvitationStatus, InvitationView } from './invitations.js';
export {
  CONNECTOR_CLIENTS,
  CONNECTOR_SCOPES,
  type ConnectorClient,
  type ConnectorScope,
} from './connector/clients.js';
export {
  ACCESS_SECONDS,
  CODE_SECONDS,
  MAX_GRANTS,
  REFRESH_GRACE_SECONDS,
  REFRESH_SECONDS,
  type AuthorizeParams,
  type AuthorizeProblem,
  type ConnectionView,
  type ConnectorIdentity,
  type ConnectorService,
  type TokenResponse,
} from './connector/service.js';
