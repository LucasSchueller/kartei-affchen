import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { failureText } from '../account/errors';
import { useAccountContext } from '../account/useAccount';
import { browserLoginDone, takeBrowserLogin } from './browserLogin';
import { listenForUrls } from './native';

/** Finishes a sign-in that ran in the browser, also when it had to start the app again. */
export default function BrowserLoginReturn({ onSignedIn }: { onSignedIn: () => void }) {
  const { t } = useTranslation();
  const { api, adopt } = useAccountContext();
  const [message, setMessage] = useState<string | null>(null);

  const finish = async (url: string): Promise<void> => {
    const login = takeBrowserLogin(url);
    if (login === null) return;
    const result = await api.appSession(login.code, login.verifier);
    if (!result.ok) {
      setMessage(
        result.kind === 'http' && result.error === 'token_invalid'
          ? t('account.appLogin.expired')
          : failureText(t, result),
      );
      return;
    }
    setMessage(null);
    adopt(result.data.user);
    browserLoginDone.emit();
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
