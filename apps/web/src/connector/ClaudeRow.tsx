import { useTranslation } from 'react-i18next';
import { useAccount } from '../account/useAccount';
import { NavRow } from '../settings/rows';

/** Entry in the settings; only for signed-in people and where the server offers the connector. */
export function ClaudeRow() {
  const { t } = useTranslation();
  const { state } = useAccount();
  if (state.status !== 'signedIn' || state.server?.connector !== true) return null;
  return (
    <NavRow
      to="/einstellungen/claude"
      icon="sparkles"
      title={t('connector.settings.title')}
      hint={t('connector.settings.rowHint')}
    />
  );
}
