import { useTranslation } from 'react-i18next';
import { IconTile, NavRow, RowText } from '../settings/rows';
import { useAccount } from './useAccount';
import { accountsHidden } from './visibility';

/** Account entry in the settings: status, sign-in link or sign-out. Calm, never blocking. */
export function AccountSection() {
  const { t } = useTranslation();
  const { state, signOut } = useAccount();
  if (state.status === 'unknown' || accountsHidden(state)) return null;

  if (state.status === 'signedIn') {
    return (
      <div className="ka-card ka-list">
        <div className="ka-row">
          <IconTile name="user" />
          <RowText
            title={t(state.offline ? 'account.signedInOffline' : 'account.signedIn', {
              name: state.user.name,
            })}
            hint={<span className="break-all">{state.user.email}</span>}
          />
          <button
            type="button"
            className="ka-btn ka-btn--secondary ka-btn--compact"
            onClick={() => void signOut()}
          >
            {t('account.signOut')}
          </button>
        </div>
        <NavRow
          to="/konto"
          icon="lock"
          title={t('account.manage')}
          hint={t('account.manageHint')}
        />
        {state.user.isAdmin && (
          <NavRow
            to="/admin"
            icon="admin"
            title={t('account.adminLink')}
            hint={t('account.adminHint')}
          />
        )}
      </div>
    );
  }

  if (state.server === null) {
    return (
      <div className="ka-card ka-row">
        <IconTile name="cloudOff" />
        <p role="status" className="min-w-0 flex-1 text-sm text-muted">
          {t(
            state.reason === 'unconfigured'
              ? 'account.errors.auth_unconfigured'
              : 'account.unavailable',
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="ka-card ka-list">
      <NavRow
        to="/anmelden"
        icon="logIn"
        title={t('account.signIn.title')}
        hint={t('account.signIn.hint')}
      />
    </div>
  );
}
