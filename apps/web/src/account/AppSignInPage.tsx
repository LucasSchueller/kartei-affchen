import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { APP_LOGIN_PATH, appReturnUrl, isChallenge } from '../platform/browserLogin';
import { AccountShell } from './AccountShell';
import type { MethodsView } from './api';
import { failureText } from './errors';
import { navigateTo } from './navigation';
import { useReauth } from './reauth';
import { SignInPage } from './SignInPage';
import { useAccountContext } from './useAccount';

/**
 * `/app-anmeldung?c=<challenge>`: the packaged app opens this page in the browser to get a session
 * (ADR 0032). Always asks before it hands the account over: any app could open this address.
 */
export function AppSignInPage() {
  const { t } = useTranslation();
  const { state, api, signOut } = useAccountContext();
  const [{ challenge, fresh }] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    return { challenge: query.get('c'), fresh: query.get('neu') === '1' };
  });
  const [methods, setMethods] = useState<MethodsView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [appUrl, setAppUrl] = useState<string | null>(null);
  const signedIn = state.status === 'signedIn';
  useEffect(() => {
    if (!signedIn || !fresh) return;
    let live = true;
    void api.methods().then((result) => {
      if (live && result.ok) setMethods(result.data);
    });
    return () => {
      live = false;
    };
  }, [signedIn, fresh, api]);
  const { run, dialog } = useReauth({
    api,
    hasPassword: methods?.password ?? null,
    hasPasskey: (methods?.passkeys.length ?? 0) > 0,
  });

  if (!isChallenge(challenge)) {
    return (
      <AccountShell title={t('account.appLogin.title')}>
        <p role="alert" className="ka-notice">
          {t('account.appLogin.startInApp')}
        </p>
      </AccountShell>
    );
  }
  if (state.status === 'unknown') return <p role="status">{t('store.loading')}</p>;
  if (state.status === 'signedOut') {
    return <SignInPage returnTo={`${APP_LOGIN_PATH}?c=${challenge}${fresh ? '&neu=1' : ''}`} />;
  }

  const confirm = async () => {
    setBusy(true);
    setMessage(null);
    const result = await run(() => api.appCode(challenge, fresh));
    setBusy(false);
    if (!result.ok) {
      setMessage(failureText(t, result));
      return;
    }
    const url = appReturnUrl(result.data.code);
    setAppUrl(url);
    navigateTo(url);
  };

  return (
    <AccountShell title={t('account.appLogin.title')}>
      <p>{t('account.appLogin.confirm', { name: state.user.name, email: state.user.email })}</p>
      <p className="text-sm text-muted">{t('account.appLogin.warning')}</p>
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      {dialog}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="ka-btn ka-btn--primary"
          disabled={busy}
          onClick={() => void confirm()}
        >
          {t('account.appLogin.submit')}
        </button>
        <button
          type="button"
          className="ka-btn ka-btn--secondary"
          disabled={busy}
          onClick={() => void signOut()}
        >
          {t('account.appLogin.otherAccount')}
        </button>
      </div>
      {appUrl && (
        // Some browsers only follow such an address after a tap.
        <p role="status">
          {t('account.appLogin.opened')}{' '}
          <a href={appUrl} className="ka-link">
            {t('account.appLogin.openApp')}
          </a>
        </p>
      )}
    </AccountShell>
  );
}
