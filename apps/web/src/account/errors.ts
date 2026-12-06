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
  'mail_unavailable',
  'auth_unconfigured',
  'validation',
  'forbidden',
  'unauthorized',
  'csrf',
]);

/**
 * Text for a failed call. A missing answer is not an error but "not possible right now"
 * (the app works offline), so it gets the calm unavailable text.
 */
export function failureText(
  t: TFunction,
  result: Extract<ApiResult<unknown>, { ok: false }>,
): string {
  if (result.kind === 'network') return t('account.unavailable');
  if (result.error === 'locked' || result.error === 'rate_limited') {
    const seconds = result.retryAfterSeconds;
    if (seconds !== undefined) {
      return t(`account.errors.${result.error}Minutes`, {
        count: Math.max(1, Math.ceil(seconds / 60)),
      });
    }
  }
  return KNOWN.has(result.error)
    ? t(`account.errors.${result.error}`)
    : t('account.errors.unknown');
}
