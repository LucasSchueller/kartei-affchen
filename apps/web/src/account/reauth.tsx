import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';
import { browserLoginDone, openBrowserLogin } from '../platform/browserLogin';
import { IS_APP } from '../platform/shell';
import { Field } from './AccountShell';
import type { AuthApi } from './api';
import { failureText } from './errors';
import type { ReauthRun } from './reauthRun';
import { useAccountContext } from './useAccount';
import { passkeysSupported, signInWithPasskey } from './passkeys';

interface Options {
  api: AuthApi;
  /** Whether the account has a password (`null`: not known yet, offer it anyway). */
  hasPassword: boolean | null;
  hasPasskey: boolean;
}

/**
 * Sensitive changes need a fresh sign-in (ADR 0020 section 4). `run` calls the action; on
 * `403 REAUTH_REQUIRED` it asks for the password or a passkey and repeats the action once.
 * If the person backs out, the original answer is returned.
 */
export function useReauth({ api, hasPassword, hasPasskey }: Options): {
  run: ReauthRun;
  dialog: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const waiting = useRef<((confirmed: boolean) => void) | null>(null);

  const finish = useCallback((confirmed: boolean) => {
    setOpen(false);
    waiting.current?.(confirmed);
    waiting.current = null;
  }, []);

  const run = useCallback<ReauthRun>(async (action) => {
    const first = await action();
    if (first.ok || first.kind !== 'http' || first.error !== 'REAUTH_REQUIRED') return first;
    const confirmed = await new Promise<boolean>((resolve) => {
      waiting.current = resolve;
      setOpen(true);
    });
    return confirmed ? action() : first;
  }, []);

  const dialog = open ? (
    <ReauthDialog
      api={api}
      offerPassword={hasPassword !== false}
      offerPasskey={hasPasskey && passkeysSupported()}
      onDone={finish}
    />
  ) : null;
  return { run, dialog };
}

function ReauthDialog({
  api,
  offerPassword,
  offerPasskey,
  onDone,
}: {
  api: AuthApi;
  offerPassword: boolean;
  offerPasskey: boolean;
  onDone: (confirmed: boolean) => void;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Google and passkeys of the packaged app: the browser confirms and hands over a fresh session.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => browserLoginDone.subscribe(() => done.current(true)), []);
  const { state } = useAccountContext();
  const account = state.status === 'signedIn' ? state.user.id : null;
  const inBrowser = () => {
    setMessage(null);
    openBrowserLogin(account).catch((e: unknown) => {
      logger.warn('opening the browser failed', { err: e });
      setMessage(t('account.appLogin.noBrowser'));
    });
  };

  const withPassword = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await api.reauth(password);
    setBusy(false);
    if (result.ok) onDone(true);
    else {
      setMessage(
        result.kind === 'http' && result.error === 'invalid_credentials'
          ? t('account.settings.reauth.wrongPassword')
          : failureText(t, result),
      );
    }
  };

  const withPasskey = async () => {
    setBusy(true);
    const result = await signInWithPasskey(api, false);
    setBusy(false);
    if (result.ok) onDone(true);
    else if (result.reason === 'server') setMessage(failureText(t, result.failure));
    else if (result.reason !== 'cancelled') setMessage(t('account.errors.passkey_browser'));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-title"
      className="ka-glass flex flex-col gap-4 p-4"
    >
      <h3 id="reauth-title" className="text-lg font-semibold">
        {t('account.settings.reauth.title')}
      </h3>
      <p>{t('account.settings.reauth.intro')}</p>
      {offerPassword && (
        <form onSubmit={(e) => void withPassword(e)} className="flex flex-col gap-3">
          <Field
            id="reauth-password"
            label={t('account.settings.reauth.password')}
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div>
            <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
              {t('account.settings.reauth.submit')}
            </button>
          </div>
        </form>
      )}
      {offerPasskey && (
        <div>
          <button
            type="button"
            className="ka-btn ka-btn--secondary"
            disabled={busy}
            onClick={() => void withPasskey()}
          >
            {t('account.settings.reauth.passkey')}
          </button>
        </div>
      )}
      {IS_APP && account !== null && (
        <div>
          <button type="button" className="ka-btn ka-btn--secondary" onClick={inBrowser}>
            {t('account.appLogin.confirmInBrowser')}
          </button>
        </div>
      )}
      {!offerPassword && !offerPasskey && !IS_APP && (
        <p className="text-sm text-muted">{t('account.settings.reauth.signInAgain')}</p>
      )}
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      <div>
        <button type="button" className="ka-btn ka-btn--secondary" onClick={() => onDone(false)}>
          {t('account.settings.reauth.cancel')}
        </button>
      </div>
    </div>
  );
}
