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
  type AuthErrorCode,
  type AuthOptions,
  type AuthResult,
  type AuthService,
  type AuthUser,
  type RequestMeta,
  type SessionView,
} from './service.js';
export { invitationContext, linkSink, type InvitationContext, type LinkSink } from './context.js';
