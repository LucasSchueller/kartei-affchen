import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from './AccountShell';
import { failureText, oauthErrorText } from './errors';
import { takeOAuthError } from './oauthReturn';
import { navigateTo } from './navigation';
import {
  cancelPasskeyCeremony,
  conditionalUiAvailable,
  passkeysSupported,
  signInWithPasskey,
  type CeremonyResult,
} from './passkeys';
import { IS_APP } from '../platform/shell';
import { openBrowserLogin } from '../platform/browserLogin';
import { logger } from '../errors/logger';
import { useAccountContext } from './useAccount';
import { hasConnectRequest } from '../connector/pending';

/**
 * Sign-in form under the settings. Never a gate: learning works without an account. With
 * `returnTo` the page that shows the form goes on by itself, Google comes back to that address.
 */
export function SignInPage({ returnTo }: { returnTo?: string }) {
  const { t } = useTranslation();
  const { state, api, adopt, signOut } = useAccountContext();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Read once: the error Google's round trip came back with (the address bar is cleaned).
  const [returned] = useState(() => takeOAuthError(window.location, window.history));
  const [conditional, setConditional] = useState(false);
  const live = useRef(true);
  // Claude sent the person here to connect: go on with that instead of the settings.
  const next = hasConnectRequest() ? '/verbinden' : '/einstellungen';

  const signedOut = state.status === 'signedOut';
  const server = state.status === 'signedOut' ? state.server : null;
  const passkeyOffered = server !== null && server.passkeys !== false && passkeysSupported();

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void cancelPasskeyCeremony();
    };
  }, []);

  const leave = (): void => {
    if (returnTo === undefined) void navigate({ to: next });
  };

  const finishPasskey = (result: CeremonyResult<Parameters<typeof adopt>[0]>): void => {
    if (!live.current) return;
    if (result.ok) {
      adopt(result.data);
      leave();
    } else if (result.reason === 'server') {
      setMessage(failureText(t, result.failure));
    } else if (result.reason === 'browser' || result.reason === 'unsupported') {
      setMessage(t('account.errors.passkey_browser'));
    }
    // 'cancelled': the person chose otherwise, no message
  };

  // Conditional UI: the e-mail field offers saved passkeys; picking one signs in.
  useEffect(() => {
    if (!signedOut || !passkeyOffered) return;
    let cancelled = false;
    void conditionalUiAvailable().then((available) => {
      if (!cancelled && available) setConditional(true);
    });
    return () => {
      cancelled = true;
    };
  }, [signedOut, passkeyOffered]);
  useEffect(() => {
    if (!conditional) return;
    void signInWithPasskey(api, true).then(finishPasskey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- started once when the field is ready
  }, [conditional, api]);

  const withPasskey = async () => {
    setBusy(true);
    setMessage(null);
    const result = await signInWithPasskey(api, false);
    if (live.current) setBusy(false);
    finishPasskey(result);
  };

  const withGoogle = async () => {
    setBusy(true);
    setMessage(null);
    const result = await api.googleStart({ mode: 'signIn', returnTo: returnTo ?? next });
    if (result.ok) {
      navigateTo(result.data.url);
      return;
    }
    setBusy(false);
    setMessage(failureText(t, result));
  };

  const inBrowser = () => {
    setMessage(null);
    openBrowserLogin(false).catch((e: unknown) => {
      logger.warn('opening the browser failed', { err: e });
      setMessage(t('account.appLogin.noBrowser'));
    });
  };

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
      leave();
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
        <div className="flex flex-col gap-5">
          {(returned || message) && (
            <p role="alert" className="ka-notice">
              {message ?? (returned ? oauthErrorText(t, returned) : null)}
            </p>
          )}
          {(passkeyOffered || server?.google === true) && (
            <div className="flex flex-col gap-3">
              {passkeyOffered && (
                <button
                  type="button"
                  className="ka-btn ka-btn--primary"
                  disabled={busy}
                  onClick={() => void withPasskey()}
                >
                  {t('account.signIn.passkey')}
                </button>
              )}
              {server?.google === true && (
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  disabled={busy}
                  onClick={() => void withGoogle()}
                >
                  {t('account.signIn.google')}
                </button>
              )}
              <p className="text-sm text-muted">{t('account.signIn.or')}</p>
            </div>
          )}
          {IS_APP && server?.appLogin === true && (
            <div className="flex flex-col gap-3">
              <button type="button" className="ka-btn ka-btn--primary" onClick={inBrowser}>
                {t('account.appLogin.start')}
              </button>
              <p className="text-sm text-muted">{t('account.signIn.or')}</p>
            </div>
          )}
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
            <Field
              id="account-email"
              label={t('account.email')}
              type="email"
              autoComplete={conditional ? 'username webauthn' : 'username'}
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
            <div className="flex items-center gap-4">
              <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
                {t('account.signIn.submit')}
              </button>
              <Link to="/passwort-vergessen" className="ka-link">
                {t('account.signIn.forgot')}
              </Link>
            </div>
          </form>
        </div>
      )}
    </AccountShell>
  );
}
