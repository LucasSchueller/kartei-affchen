import { useEffect, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { MIN_PASSWORD_LENGTH, isOutage } from './api';
import { failureText, oauthErrorText } from './errors';
import { navigateTo } from './navigation';
import { takeOAuthError } from './oauthReturn';
import { addPasskey, passkeysSupported } from './passkeys';
import { readFragmentToken } from './fragmentToken';
import { useAccountContext } from './useAccount';

type Check =
  | { step: 'checking' }
  | { step: 'ready'; email: string }
  | { step: 'failed'; message: string; retry?: boolean }
  | { step: 'done' };

/** Accepts an invitation (`/einladung#t=...`): shows the invited address, asks name and password. */
export function InvitationPage() {
  const { t } = useTranslation();
  const { state, api, adopt } = useAccountContext();
  // Read once: the fragment is removed from the address bar while reading.
  const [token] = useState(() => readFragmentToken(window.location, window.history));
  // Google sends the person back here with `?error=` when the registration was refused.
  const [returned] = useState(() => takeOAuthError(window.location, window.history));
  const [check, setCheck] = useState<Check>(
    token === null
      ? {
          step: 'failed',
          message:
            returned === null
              ? t('account.errors.invitation_invalid')
              : oauthErrorText(t, returned),
        }
      : { step: 'checking' },
  );
  const googleOffered = state.status === 'signedOut' && state.server?.google === true;
  const [passkeyMessage, setPasskeyMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [passkeyAdded, setPasskeyAdded] = useState(false);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (token === null) return;
    let live = true;
    void api.checkInvitation(token).then((result) => {
      if (!live) return;
      setCheck(
        result.ok
          ? { step: 'ready', email: result.data.email }
          : {
              step: 'failed',
              message: failureText(t, result),
              // The token is already gone from the address bar, so reloading would lose it.
              retry: result.kind === 'network' || isOutage(result) || result.status === 429,
            },
      );
    });
    return () => {
      live = false;
    };
  }, [api, token, t, attempt]);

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

  const withGoogle = async () => {
    if (token === null) return;
    setBusy(true);
    setMessage(null);
    const result = await api.googleStart({ mode: 'register', invitationToken: token });
    if (result.ok) {
      navigateTo(result.data.url);
      return;
    }
    setBusy(false);
    setMessage(failureText(t, result));
  };

  const addFirstPasskey = async () => {
    setPasskeyMessage(null);
    const result = await addPasskey(api, '');
    if (result.ok) {
      setPasskeyAdded(true);
      setPasskeyMessage({ ok: true, text: t('account.invitation.passkeyAdded') });
    } else if (result.reason === 'server') {
      setPasskeyMessage({ ok: false, text: failureText(t, result.failure) });
    } else if (result.reason === 'duplicate') {
      setPasskeyMessage({ ok: false, text: t('account.errors.passkey_duplicate') });
    } else if (result.reason !== 'cancelled') {
      setPasskeyMessage({ ok: false, text: t('account.errors.passkey_browser') });
    }
  };

  return (
    <AccountShell title={t('account.invitation.title')}>
      {check.step === 'checking' && <p role="status">{t('account.invitation.checking')}</p>}
      {check.step === 'failed' && (
        <>
          <p role="alert" className="ka-notice">
            {check.message}
          </p>
          {check.retry && (
            <div>
              <button
                type="button"
                className="ka-btn ka-btn--primary"
                onClick={() => {
                  setCheck({ step: 'checking' });
                  setAttempt((n) => n + 1);
                }}
              >
                {t('common.retry')}
              </button>
            </div>
          )}
        </>
      )}
      {check.step === 'ready' && (
        <div className="flex flex-col gap-5">
          {googleOffered && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="ka-btn ka-btn--secondary"
                disabled={busy}
                onClick={() => void withGoogle()}
              >
                {t('account.invitation.google')}
              </button>
              <p className="text-sm text-muted">
                {t('account.invitation.googleHint', { email: check.email })}
              </p>
              <p className="text-sm text-muted">{t('account.invitation.or')}</p>
            </div>
          )}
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
        </div>
      )}
      {check.step === 'done' && (
        <div className="flex flex-col gap-3">
          <p role="status">{t('account.invitation.done')}</p>
          {passkeysSupported() && !passkeyAdded && (
            <div className="ka-glass flex flex-col gap-2 p-3">
              <p className="text-sm">{t('account.invitation.passkeyOffer')}</p>
              <div>
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  onClick={() => void addFirstPasskey()}
                >
                  {t('account.invitation.passkeyAdd')}
                </button>
              </div>
            </div>
          )}
          {passkeyMessage && (
            <p
              role={passkeyMessage.ok ? 'status' : 'alert'}
              className={passkeyMessage.ok ? '' : 'ka-notice'}
            >
              {passkeyMessage.text}
            </p>
          )}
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
