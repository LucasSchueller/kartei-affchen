import { useTranslation } from 'react-i18next';
import { RewardsToggle } from '../rewards/enabled';
import { MascotToggle } from '../theme/mascot';
import { MotionToggle } from '../theme/motion';
import { ReadingSettings } from '../theme/ReadingSettings';
import { ThemeChoice } from '../theme/ThemeChoice';
import { SettingsCard } from './rows';
import { SettingsShell } from './SettingsShell';

/** `/einstellungen/aussehen`: everything about the look; stored on this device only. */
export function AppearancePage() {
  const { t } = useTranslation();
  return (
    <SettingsShell title={t('settings.appearance.title')} intro={t('settings.appearance.intro')}>
      <SettingsCard icon="palette" title={t('theme.title')} hint={t('theme.hint')}>
        <ThemeChoice />
      </SettingsCard>
      <SettingsCard
        icon="caseSensitive"
        title={t('settings.reading.title')}
        hint={t('settings.reading.hint')}
      >
        <ReadingSettings />
      </SettingsCard>
      <div className="ka-card ka-list">
        <MascotToggle />
        <MotionToggle />
        <RewardsToggle />
      </div>
    </SettingsShell>
  );
}
