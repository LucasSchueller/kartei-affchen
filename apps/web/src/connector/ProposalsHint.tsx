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
  const target = only
    ? ({ to: '/vorschlaege/$proposalId', params: { proposalId: only.id } } as const)
    : ({ to: '/vorschlaege' } as const);
  return (
    <div className="ka-card ka-list" role="status" data-testid="proposals-hint">
      <Link {...target} className="ka-row">
        <Icon name="sparkles" size={20} className="flex-none text-[var(--ka-hue-violet)]" />
        <span className="min-w-0 flex-1">
          {only
            ? t('connector.hint.one', { title: only.title })
            : t('connector.hint.many', { count: open.length })}
        </span>
        <Icon name="chevron" size={20} className="flex-none text-muted" />
      </Link>
    </div>
  );
}
