import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { useAccount } from './useAccount';
import { accountsHidden } from './visibility';

/** Account entry in the settings: status, sign-in link or sign-out. Calm, never blocking. */
export function AccountSection() {
  const { t } = useTranslation();
  const { state, signOut } = useAccount();
  if (state.status === 'unknown' || accountsHidden(state)) return null;

  if (state.status === 'signedIn') {
    return (
      <div className="flex flex-col gap-2">
        <div className="ka-glass flex items-center justify-between gap-3 p-4">
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">
              {t(state.offline ? 'account.signedInOffline' : 'account.signedIn', {
                name: state.user.name,
              })}
            </span>
            <span className="text-sm text-muted">{state.user.email}</span>
          </span>
          <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void signOut()}>
            {t('account.signOut')}
          </button>
        </div>
        <Link to="/konto" className="ka-card flex items-center gap-3 p-4 no-underline">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">{t('account.manage')}</span>
            <span className="text-sm text-muted">{t('account.manageHint')}</span>
          </span>
          <Icon name="chevron" />
        </Link>
        {state.user.isAdmin && (
          <Link to="/admin" className="ka-card flex items-center gap-3 p-4 no-underline">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('account.adminLink')}</span>
              <span className="text-sm text-muted">{t('account.adminHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        )}
      </div>
    );
  }

  if (state.server === null) {
    return (
      <p role="status" className="ka-glass p-4 text-sm text-muted">
        {t(
          state.reason === 'unconfigured'
            ? 'account.errors.auth_unconfigured'
            : 'account.unavailable',
        )}
      </p>
    );
  }

  return (
    <Link to="/anmelden" className="ka-card flex items-center gap-3 p-4 no-underline">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{t('account.signIn.title')}</span>
        <span className="text-sm text-muted">{t('account.signIn.hint')}</span>
      </span>
      <Icon name="chevron" />
    </Link>
  );
}
