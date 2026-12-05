import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { failureText } from './errors';
import { useAccountContext } from './useAccount';

/** "Forgot password": the server always answers 202; without mail the admin has to help. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const { state, api } = useAccountContext();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const noMail = state.status === 'signedOut' && state.server !== null && !state.server.mail;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await api.forgotPassword(email.trim());
    setBusy(false);
    if (result.ok) setSent(true);
    else setMessage(failureText(t, result));
  };

  return (
    <AccountShell title={t('account.forgot.title')}>
      {noMail && (
        <p role="status" className="ka-notice">
          {t('account.forgot.noMail')}
        </p>
      )}
      {sent && <p role="status">{t('account.forgot.sent')}</p>}
      {!noMail && !sent && (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <p>{t('account.forgot.intro')}</p>
          <Field
            id="account-email"
            label={t('account.email')}
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {message && (
            <p role="alert" className="ka-notice">
              {message}
            </p>
          )}
          <div>
            <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
              {t('account.forgot.submit')}
            </button>
          </div>
        </form>
      )}
    </AccountShell>
  );
}
