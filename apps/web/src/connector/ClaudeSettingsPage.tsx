import { useCallback, useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { failureText } from '../account/errors';
import { formatDate } from '../account/format';
import { useAccountContext } from '../account/useAccount';
import { SettingsCard } from '../settings/rows';
import { SettingsShell } from '../settings/SettingsShell';
import type { ConnectionView } from './api';
import { CopyAddress } from './CopyAddress';
import { RightsText } from './RightsText';

const STEPS = ['open', 'add', 'signIn', 'ask'] as const;
const CONNECTORS_URL = 'https://claude.ai/customize/connectors';

/** "Claude" in the settings: how to connect, what is connected, and how to end it. */
export function ClaudeSettingsPage() {
  const { t } = useTranslation();
  const { state, api } = useAccountContext();
  const [data, setData] = useState<{ url: string; connections: ConnectionView[] } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = state.status === 'signedIn';

  const load = useCallback(async () => {
    const result = await api.connector.connections();
    if (result.ok) setData(result.data);
    else
      setNotice({
        ok: false,
        text:
          result.kind === 'http' && result.status === 404
            ? t('connector.settings.off')
            : failureText(t, result),
      });
  }, [api, t]);
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  const disconnect = async (id: string) => {
    setBusy(true);
    setNotice(null);
    const result = await api.connector.disconnect(id);
    // 404: it already ended elsewhere, which is what the person wanted.
    if (result.ok || (result.kind === 'http' && result.status === 404)) {
      setNotice({ ok: true, text: t('connector.settings.disconnected') });
      await load();
    } else {
      setNotice({ ok: false, text: failureText(t, result) });
    }
    setBusy(false);
  };

  return (
    <SettingsShell title={t('connector.settings.title')} intro={t('connector.settings.intro')}>
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className="ka-notice">
          {notice.text}
        </p>
      )}
      {state.status === 'signedOut' && (
        <p className="ka-notice">
          {t('connector.settings.needsAccount')}{' '}
          <Link to="/anmelden" className="ka-link">
            {t('account.signIn.title')}
          </Link>
        </p>
      )}
      {data && (
        <>
          {data.connections.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="px-1 font-semibold text-secondary">
                {t('connector.settings.connections')}
              </h3>
              <ul className="ka-card ka-list" data-testid="connections">
                {data.connections.map((c) => (
                  <li key={c.id} className="ka-row">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-sm text-muted">
                        <RightsText scopes={c.scopes} />
                      </span>
                      <span className="text-sm text-muted">
                        {t('connector.settings.since', { date: formatDate(c.createdAt) })}{' '}
                        {c.lastUsedAt === null
                          ? t('connector.settings.neverUsed')
                          : t('connector.settings.lastUsed', { date: formatDate(c.lastUsedAt) })}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="ka-btn ka-btn--secondary ka-btn--compact"
                      disabled={busy}
                      onClick={() => void disconnect(c.id)}
                    >
                      {t('connector.settings.disconnect')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Link to="/vorschlaege" className="ka-link self-start">
            {t('connector.settings.toProposals')}
          </Link>
          <SettingsCard
            icon="link"
            title={t('connector.settings.setup')}
            hint={t('connector.settings.setupHint')}
          >
            <CopyAddress url={data.url} />
            <ol className="flex list-decimal flex-col gap-2 pl-5">
              {STEPS.map((step) => (
                <li key={step}>
                  {t(`connector.settings.steps.${step}`)}
                  {step === 'open' && (
                    <>
                      {' '}
                      <a href={CONNECTORS_URL} target="_blank" rel="noreferrer" className="ka-link">
                        {t('connector.settings.openClaude')}
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </SettingsCard>
          <SettingsCard
            icon="shield"
            title={t('connector.settings.safety')}
            hint={t('connector.settings.safetyHint')}
          />
        </>
      )}
    </SettingsShell>
  );
}
