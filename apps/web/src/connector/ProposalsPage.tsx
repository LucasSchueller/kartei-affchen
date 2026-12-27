import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { failureText } from '../account/errors';
import { formatDate } from '../account/format';
import { useAccount } from '../account/useAccount';
import { usePageTitle } from '../pageTitle';
import type { ProposalSummary } from './api';
import { useProposals } from './useProposals';

/** All proposals of Claude: waiting ones first, decided ones for 30 days. */
export function ProposalsPage() {
  const { t } = useTranslation();
  usePageTitle(t('connector.proposals.title'));
  const { state } = useAccount();
  const { proposals, failure } = useProposals();
  const open = (proposals ?? []).filter((p) => p.status === 'open');
  const decided = (proposals ?? []).filter((p) => p.status !== 'open');
  return (
    <section className="flex flex-col gap-5">
      <Link
        to="/decks"
        className="ka-link inline-flex min-h-11 items-center gap-1 self-start no-underline"
      >
        <Icon name="left" size={16} />
        {t('common.back')}
      </Link>
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold">{t('connector.proposals.title')}</h2>
        <p className="text-secondary">{t('connector.proposals.intro')}</p>
      </div>
      {state.status === 'signedOut' && (
        <p className="ka-notice">
          {t('connector.settings.needsAccount')}{' '}
          <Link to="/anmelden" className="ka-link">
            {t('account.signIn.title')}
          </Link>
        </p>
      )}
      {failure && (
        <p role="alert" className="ka-notice">
          {failureText(t, failure)}
        </p>
      )}
      {proposals && open.length === 0 && <p>{t('connector.proposals.none')}</p>}
      {open.length > 0 && <List proposals={open} />}
      {decided.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="px-1 font-semibold text-secondary">{t('connector.proposals.decided')}</h3>
          <List proposals={decided} />
        </section>
      )}
    </section>
  );
}

function List({ proposals }: { proposals: readonly ProposalSummary[] }) {
  const { t } = useTranslation();
  return (
    <ul className="ka-card ka-list">
      {proposals.map((p) => (
        <li key={p.id}>
          <Link to="/vorschlaege/$proposalId" params={{ proposalId: p.id }} className="ka-row">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{p.title}</span>
              <span className="text-sm text-muted">
                {p.status === 'accepted'
                  ? t('connector.proposals.accepted', {
                      count: p.acceptedCount ?? 0,
                      total: p.noteCount,
                    })
                  : p.status === 'rejected'
                    ? t('connector.proposals.rejected')
                    : t('connector.proposals.waiting', {
                        count: p.noteCount,
                        date: formatDate(p.createdAt),
                      })}
              </span>
            </span>
            <Icon name="chevron" size={20} className="flex-none text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
