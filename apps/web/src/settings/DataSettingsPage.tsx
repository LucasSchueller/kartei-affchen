import { useTranslation } from 'react-i18next';
import { DataPage } from '../data/DataPage';
import { SettingsShell } from './SettingsShell';

/** `/daten`: bring cards in and hand them on. The backup has its own page. */
export function DataSettingsPage() {
  const { t } = useTranslation();
  return (
    <SettingsShell title={t('data.title')} intro={t('data.intro')}>
      <DataPage />
    </SettingsShell>
  );
}
