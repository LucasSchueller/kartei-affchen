import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { MIN_PASSWORD_LENGTH } from './api';
import { failureText } from './errors';
import { readFragmentToken } from './fragmentToken';
import { useAccountContext } from './useAccount';

/** Sets a new password from a reset link (`/passwort-neu#t=...`). */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [token] = useState(() => readFragmentToken(window.location, window.history));
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(
    token === null ? t('account.errors.token_invalid') : null,
  );
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (token === null) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(t('account.errors.passwordTooShort', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    setPasswordError(null);
    setBusy(true);
    setMessage(null);
    const result = await api.resetPassword(token, password);
    setBusy(false);
    if (result.ok) setDone(true);
    else setMessage(failureText(t, result));
  };

  return (
    <AccountShell title={t('account.reset.title')}>
      {done ? (
        <div className="flex flex-col gap-3">
          <p role="status">{t('account.reset.done')}</p>
          <div>
            <Link to="/anmelden" className="ka-btn ka-btn--primary no-underline">
              {t('account.signIn.submit')}
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {token !== null && (
            <Field
              id="account-new-password"
              label={t('account.newPassword')}
              hint={t('account.passwordHint', { min: MIN_PASSWORD_LENGTH })}
              type="password"
              autoComplete="new-password"
              error={passwordError}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          {message && (
            <p role="alert" className="ka-notice">
              {message}
            </p>
          )}
          {token === null && (
            <div>
              <Link to="/passwort-vergessen" className="ka-btn ka-btn--primary no-underline">
                {t('account.reset.requestNew')}
              </Link>
            </div>
          )}
          {token !== null && (
            <div>
              <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
                {t('account.reset.submit')}
              </button>
            </div>
          )}
        </form>
      )}
    </AccountShell>
  );
}
