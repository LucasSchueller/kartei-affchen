import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { useProposals } from './useProposals';

/** Quiet hint on the home page; without network or account there is simply nothing to see. */
export function ProposalsHint() {
  const { t } = useTranslation();
  const { proposals } = useProposals();
  const open = (proposals ?? []).filter((p) => p.status === 'open');
  if (open.length === 0) return null;
  const only = open.length === 1 ? open[0] : undefined;
  const row = (
    <>
      <Icon name="sparkles" size={20} className="flex-none text-[var(--ka-primary)]" />
      <span className="min-w-0 flex-1">
        {only
          ? t('connector.hint.one', { title: only.title })
          : t('connector.hint.many', { count: open.length })}
      </span>
      <Icon name="chevron" size={20} className="flex-none text-muted" />
    </>
  );
  return (
    <div className="ka-card ka-list" role="status" data-testid="proposals-hint">
      {only ? (
        <Link to="/vorschlaege/$proposalId" params={{ proposalId: only.id }} className="ka-row">
          {row}
        </Link>
      ) : (
        <Link to="/vorschlaege" className="ka-row">
          {row}
        </Link>
      )}
    </div>
  );
}
