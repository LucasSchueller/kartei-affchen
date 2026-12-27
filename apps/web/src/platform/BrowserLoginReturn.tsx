import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { failureText } from '../account/errors';
import { useAccountContext } from '../account/useAccount';
import { browserLoginDone, endBrowserLogin, isWaitingFor, readBrowserLogin } from './browserLogin';
import { listenForUrls } from './native';

/** Finishes a sign-in that ran in the browser, also when it had to start the app again. */
export default function BrowserLoginReturn({ onSignedIn }: { onSignedIn: () => void }) {
  const { t } = useTranslation();
  const { api, adopt } = useAccountContext();
  const [message, setMessage] = useState<string | null>(null);

  const tried = useRef(new Set<string>());

  const finish = async (url: string): Promise<void> => {
    const login = readBrowserLogin(url);
    // The system may deliver the same address twice.
    if (login === null || tried.current.has(login.code)) return;
    tried.current.add(login.code);
    const result = await api.appSession(login.code, login.verifier, login.account);
    if (!result.ok) {
      // Without an answer from the server the code still counts: opening the app again retries.
      if (result.kind !== 'http' || result.error !== 'token_invalid') {
        tried.current.delete(login.code);
      }
      // A foreign code that lost against the right one is nothing to report.
      if (!isWaitingFor(login)) return;
      setMessage(
        result.kind === 'http' && result.error === 'token_invalid'
          ? t('account.appLogin.expired')
          : failureText(t, result),
      );
      return;
    }
    endBrowserLogin(login);
    setMessage(null);
    adopt(result.data.user);
    if (login.account !== null) browserLoginDone.emit();
    onSignedIn();
  };
  const latest = useRef(finish);
  useEffect(() => {
    latest.current = finish;
  });
  useEffect(() => listenForUrls((url) => void latest.current(url)), []);

  if (message === null) return null;
  return (
    <div role="alert" className="ka-notice flex items-center gap-3">
      <span className="min-w-0 flex-1">{message}</span>
      <button type="button" className="ka-btn ka-btn--secondary" onClick={() => setMessage(null)}>
        {t('appError.dismiss')}
      </button>
    </div>
  );
}
