import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { failureText } from './errors';
import { useAccountContext } from './useAccount';

/** Sign-in form under the settings. Never a gate: learning works without an account. */
export function SignInPage() {
  const { t } = useTranslation();
  const { state, api, adopt, signOut } = useAccountContext();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === 'signedIn') {
    return (
      <AccountShell title={t('account.signIn.title')}>
        <p role="status">
          {t(state.offline ? 'account.signedInOffline' : 'account.signedIn', {
            name: state.user.name,
          })}
        </p>
        <div>
          <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void signOut()}>
            {t('account.signOut')}
          </button>
        </div>
      </AccountShell>
    );
  }

  const unconfigured = state.status === 'signedOut' && state.reason === 'unconfigured';
  const offline = state.status === 'signedOut' && state.reason === 'offline';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await api.signIn(email.trim(), password);
    setBusy(false);
    if (result.ok) {
      adopt(result.data.user);
      void navigate({ to: '/einstellungen' });
    } else {
      setMessage(failureText(t, result));
    }
  };

  return (
    <AccountShell title={t('account.signIn.title')}>
      {unconfigured || offline ? (
        <p role="status" className="ka-notice">
          {t(unconfigured ? 'account.errors.auth_unconfigured' : 'account.unavailable')}
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <Field
            id="account-email"
            label={t('account.email')}
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            id="account-password"
            label={t('account.password')}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {message && (
            <p role="alert" className="ka-notice">
              {message}
            </p>
          )}
          <div className="flex items-center gap-4">
            <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
              {t('account.signIn.submit')}
            </button>
            <Link to="/passwort-vergessen" className="ka-link">
              {t('account.signIn.forgot')}
            </Link>
          </div>
        </form>
      )}
    </AccountShell>
  );
}
