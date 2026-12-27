import type { TFunction } from 'i18next';
import type { ApiResult } from './api';

/** Server error codes that have their own text under `account.errors.*`. */
const KNOWN = new Set([
  'invalid_credentials',
  'locked',
  'rate_limited',
  'invitation_invalid',
  'invitation_expired',
  'invitation_used',
  'email_taken',
  'weak_password',
  'token_invalid',
  'account_mismatch',
  'mail_unavailable',
  'auth_unconfigured',
  'validation',
  'forbidden',
  'unauthorized',
  'csrf',
  'REAUTH_REQUIRED',
  'LAST_METHOD',
  'password_set',
  'not_found',
  'accountMismatch',
]);

/** Better Auth's passkey codes that all mean "the passkey ceremony did not work". */
const PASSKEY_FAILED = new Set([
  'AUTHENTICATION_FAILED',
  'CHALLENGE_NOT_FOUND',
  'FAILED_TO_VERIFY_REGISTRATION',
  'PASSKEY_NOT_FOUND',
]);

/** `?error=` values the server and Better Auth send back from Google (text under `account.errors.oauth.*`). */
const OAUTH_ERRORS = new Set([
  'invitation_required',
  'invitation_email_mismatch',
  'email_not_verified',
  'invitation_invalid',
  'link_session_changed',
  'account_already_linked_to_different_user',
  'unable_to_link_account',
  'access_denied',
  'state_mismatch',
  'please_restart_the_process',
]);

/** Text for the error code Google's round trip came back with. Unknown codes get a calm default. */
export function oauthErrorText(t: TFunction, code: string): string {
  return OAUTH_ERRORS.has(code)
    ? t(`account.errors.oauth.${code}`)
    : t('account.errors.oauth.unknown');
}

/**
 * Text for a failed call. A missing answer is not an error but "not possible right now"
 * (the app works offline), so it gets the calm unavailable text.
 */
export function failureText(
  t: TFunction,
  result: Extract<ApiResult<unknown>, { ok: false }>,
): string {
  if (result.kind === 'network' || result.error === 'unavailable') return t('account.unavailable');
  if (result.error === 'locked' || result.error === 'rate_limited') {
    const seconds = result.retryAfterSeconds;
    if (seconds !== undefined) {
      return t(`account.errors.${result.error}Minutes`, {
        count: Math.max(1, Math.ceil(seconds / 60)),
      });
    }
  }
  if (PASSKEY_FAILED.has(result.error)) return t('account.errors.passkey_failed');
  return KNOWN.has(result.error)
    ? t(`account.errors.${result.error}`)
    : t('account.errors.unknown');
}
