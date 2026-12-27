import { useTranslation } from 'react-i18next';
import { BackupSection } from '../data/BackupSection';
import { RestoreSection } from '../data/RestoreSection';
import { StoragePersistence } from '../offline/StoragePersistence';
import { SettingsShell } from './SettingsShell';

/** `/einstellungen/sicherung`: back up, be reminded, restore, and the browser's storage promise. */
export function BackupPage() {
  const { t } = useTranslation();
  return (
    <SettingsShell title={t('backup.pageTitle')} intro={t('backup.pageIntro')}>
      <BackupSection />
      <RestoreSection />
      <StoragePersistence />
    </SettingsShell>
  );
}
