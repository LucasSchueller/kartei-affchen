import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { CustomLinkKinds } from '../links/CustomLinkKinds';
import { AccountSection } from '../account/AccountSection';
import { StoragePersistence } from '../offline/StoragePersistence';
import { SyncSection } from '../sync/SyncSection';
import { MascotToggle } from '../theme/mascot';
import { ReadingSettings } from '../theme/ReadingSettings';
import { MotionToggle } from '../theme/motion';
import { ThemeToggle } from '../theme/ThemeToggle';

/** Device-local settings, the backup, and the entry points to presets and the error report. */
export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-5">
      <h2 className="text-2xl font-semibold">{t('settings.title')}</h2>
      <div className="ka-glass flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">{t('settings.appearance')}</h3>
          <ThemeToggle />
        </div>
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">{t('settings.mascot')}</h3>
          <MascotToggle />
        </div>
        <MotionToggle />
        <StoragePersistence />
      </div>
      <div className="ka-glass p-4">
        <ReadingSettings />
      </div>
      <AccountSection />
      <SyncSection />
      <h3 className="text-lg font-semibold">{t('settings.more')}</h3>
      <ul className="flex flex-col gap-2">
        <li>
          <Link to="/daten" className="ka-card flex items-center gap-3 p-4 no-underline">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.data')}</span>
              <span className="text-sm text-muted">{t('settings.dataHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
        <li>
          <Link to="/presets" className="ka-card flex items-center gap-3 p-4 no-underline">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.presets')}</span>
              <span className="text-sm text-muted">{t('settings.presetsHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
        <li>
          <Link to="/quellen" className="ka-card flex items-center gap-3 p-4 no-underline">
            <Icon name="bookOpen" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.sources')}</span>
              <span className="text-sm text-muted">{t('settings.sourcesHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
        <li>
          <Link to="/glossar" className="ka-card flex items-center gap-3 p-4 no-underline">
            <Icon name="fileText" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.glossary')}</span>
              <span className="text-sm text-muted">{t('settings.glossaryHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
        <li>
          <Link to="/verknuepfungen" className="ka-card flex items-center gap-3 p-4 no-underline">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.links')}</span>
              <span className="text-sm text-muted">{t('settings.linksHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
        <li>
          <Link to="/fehlerbericht" className="ka-card flex items-center gap-3 p-4 no-underline">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('settings.errorReport')}</span>
              <span className="text-sm text-muted">{t('settings.errorReportHint')}</span>
            </span>
            <Icon name="chevron" />
          </Link>
        </li>
      </ul>
      <CustomLinkKinds />
      <h3 className="text-lg font-semibold">{t('settings.legal')}</h3>
      <ul className="flex flex-col gap-2">
        {(['impressum', 'datenschutz'] as const).map((page) => (
          <li key={page}>
            <Link to={`/${page}`} className="ka-card flex items-center gap-3 p-4 no-underline">
              <span className="min-w-0 flex-1 font-medium">{t(`settings.${page}`)}</span>
              <Icon name="chevron" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
