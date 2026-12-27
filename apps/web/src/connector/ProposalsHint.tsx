import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useProposals } from './useProposals';

/** Quiet hint on the home page; without network or account there is simply nothing to see. */
export function ProposalsHint() {
  const { t } = useTranslation();
  const { proposals } = useProposals();
  const open = (proposals ?? []).filter((p) => p.status === 'open');
  if (open.length === 0) return null;
  const only = open.length === 1 ? open[0] : undefined;
  return (
    <div
      className="ka-notice flex flex-wrap items-center justify-between gap-2"
      role="status"
      data-testid="proposals-hint"
    >
      <span className="text-sm">
        {only
          ? t('connector.hint.one', { title: only.title })
          : t('connector.hint.many', { count: open.length })}
      </span>
      {only ? (
        <Link
          to="/vorschlaege/$proposalId"
          params={{ proposalId: only.id }}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {t('connector.hint.action')}
        </Link>
      ) : (
        <Link to="/vorschlaege" className="ka-btn ka-btn--secondary ka-btn--compact">
          {t('connector.hint.action')}
        </Link>
      )}
    </div>
  );
}
