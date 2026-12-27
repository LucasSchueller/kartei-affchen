import { useTranslation } from 'react-i18next';
import { CustomLinkKinds } from '../links/CustomLinkKinds';
import { SettingsShell } from './SettingsShell';

/** `/einstellungen/verknuepfungsarten`: the user's own kinds of links between cards. */
export function LinkKindsPage() {
  const { t } = useTranslation();
  return (
    <SettingsShell title={t('links.kinds.title')} intro={t('links.kinds.hint')}>
      <CustomLinkKinds />
    </SettingsShell>
  );
}
