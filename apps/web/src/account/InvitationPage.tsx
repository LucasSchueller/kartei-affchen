import { useEffect, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { MIN_PASSWORD_LENGTH } from './api';
import { failureText } from './errors';
import { readFragmentToken } from './fragmentToken';
import { useAccountContext } from './useAccount';

type Check =
  | { step: 'checking' }
  | { step: 'ready'; email: string }
  | { step: 'failed'; message: string }
  | { step: 'done' };

/** Accepts an invitation (`/einladung#t=...`): shows the invited address, asks name and password. */
export function InvitationPage() {
  const { t } = useTranslation();
  const { api, adopt } = useAccountContext();
  // Read once: the fragment is removed from the address bar while reading.
  const [token] = useState(() => readFragmentToken(window.location, window.history));
  const [check, setCheck] = useState<Check>(
    token === null
      ? { step: 'failed', message: t('account.errors.invitation_invalid') }
      : { step: 'checking' },
  );
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (token === null) return;
    let live = true;
    void api.checkInvitation(token).then((result) => {
      if (!live) return;
      setCheck(
        result.ok
          ? { step: 'ready', email: result.data.email }
          : { step: 'failed', message: failureText(t, result) },
      );
    });
    return () => {
      live = false;
    };
  }, [api, token, t]);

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
    const result = await api.register(token, name.trim(), password);
    setBusy(false);
    if (result.ok) {
      adopt(result.data.user);
      setCheck({ step: 'done' });
    } else {
      setMessage(failureText(t, result));
    }
  };

  return (
    <AccountShell title={t('account.invitation.title')}>
      {check.step === 'checking' && <p role="status">{t('account.invitation.checking')}</p>}
      {check.step === 'failed' && (
        <p role="alert" className="ka-notice">
          {check.message}
        </p>
      )}
      {check.step === 'ready' && (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <p>{t('account.invitation.intro', { email: check.email })}</p>
          <Field
            id="account-name"
            label={t('account.name')}
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            id="account-new-password"
            label={t('account.password')}
            hint={t('account.passwordHint', { min: MIN_PASSWORD_LENGTH })}
            type="password"
            autoComplete="new-password"
            error={passwordError}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {message && (
            <p role="alert" className="ka-notice">
              {message}
            </p>
          )}
          <div>
            <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
              {t('account.invitation.submit')}
            </button>
          </div>
        </form>
      )}
      {check.step === 'done' && (
        <div className="flex flex-col gap-3">
          <p role="status">{t('account.invitation.done')}</p>
          <p className="ka-notice">{t('account.invitation.installedHint')}</p>
          <div>
            <Link to="/decks" className="ka-btn ka-btn--primary no-underline">
              {t('account.invitation.toDecks')}
            </Link>
          </div>
        </div>
      )}
    </AccountShell>
  );
}
