import { PageTitle } from '../PageTitle';
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { MethodsView } from '../account/api';
import { failureText } from '../account/errors';
import { navigateTo } from '../account/navigation';
import { useReauth } from '../account/reauth';
import { useAccountContext } from '../account/useAccount';
import { usePageTitle } from '../pageTitle';
import type { ConnectRequestView, Right } from './api';
import { clearConnectRequest, connectRequest } from './pending';
import { rightKey } from './RightsText';

/** Consent page (OAuth authorization endpoint): who asks, which rights, yes or no. */
export function ConnectPage() {
  const { state } = useAccountContext();
  const accountId = state.status === 'signedIn' ? state.user.id : null;
  // Another account starts over: rights and re-authentication belong to the person shown.
  return <Consent key={accountId ?? ''} accountId={accountId} />;
}

function Consent({ accountId }: { accountId: string | null }) {
  const { t } = useTranslation();
  usePageTitle(t('connector.connect.title'));
  const { state, api } = useAccountContext();
  // Read once: approving clears the stored request while the page is still visible.
  const [params] = useState(connectRequest);
  const [request, setRequest] = useState<ConnectRequestView | null>(null);
  const [methods, setMethods] = useState<MethodsView | null>(null);
  const [chosen, setChosen] = useState<readonly Right[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (accountId === null || params === null) return;
    let live = true;
    void Promise.all([api.connector.check(accountId, params), api.methods()]).then(
      ([checked, known]) => {
        if (!live) return;
        if (known.ok) setMethods(known.data);
        if (checked.ok) {
          setRequest(checked.data);
          setChosen(checked.data.scopes);
        } else {
          setMessage(
            checked.kind === 'http' && (checked.status === 422 || checked.status === 404)
              ? t('connector.connect.invalid')
              : failureText(t, checked),
          );
        }
      },
    );
    return () => {
      live = false;
    };
  }, [accountId, api, params, t]);

  const { run, dialog } = useReauth({
    api,
    hasPassword: methods?.password ?? null,
    hasPasskey: (methods?.passkeys.length ?? 0) > 0,
  });

  const leave = (url: string) => {
    clearConnectRequest();
    navigateTo(url);
  };
  const approve = async () => {
    if (accountId === null || params === null) return;
    setBusy(true);
    setMessage(null);
    const result = await run(() => api.connector.approve(accountId, params, chosen));
    if (result.ok) {
      leave(result.data.redirectTo);
      return;
    }
    setBusy(false);
    setMessage(failureText(t, result));
  };

  return (
    <section className="flex flex-col gap-5">
      <PageTitle title={t('connector.connect.title')} />
      {params === null && <p className="ka-notice">{t('connector.connect.nothing')}</p>}
      {params !== null && state.status === 'signedOut' && (
        <>
          <p>{t('connector.connect.signInFirst')}</p>
          <div>
            <Link to="/anmelden" className="ka-btn ka-btn--primary">
              {t('account.signIn.title')}
            </Link>
          </div>
        </>
      )}
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      {request && state.status === 'signedIn' && (
        <>
          <p>
            {t('connector.connect.intro', {
              client: request.client.name,
              host: request.client.host,
            })}
          </p>
          <p className="text-sm text-muted break-all">
            {t('connector.connect.account', { email: state.user.email })}
          </p>
          <fieldset className="ka-card ka-list">
            <legend className="sr-only">{t('connector.connect.rights')}</legend>
            {request.scopes.map((right) => (
              <label key={right} className="ka-row cursor-pointer">
                <input
                  type="checkbox"
                  className="ka-switch"
                  checked={chosen.includes(right)}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked ? [...chosen, right] : chosen.filter((r) => r !== right),
                    )
                  }
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">
                    {t(`connector.rights.${rightKey(right)}.title`)}
                  </span>
                  <span className="text-sm text-muted">
                    {t(`connector.rights.${rightKey(right)}.hint`)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="ka-notice text-sm">{t('connector.connect.privacy')}</p>
          {dialog}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="ka-btn ka-btn--primary"
              disabled={busy || chosen.length === 0}
              onClick={() => void approve()}
            >
              {t('connector.connect.approve')}
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              onClick={() => leave(request.deniedTo)}
            >
              {t('connector.connect.deny')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
