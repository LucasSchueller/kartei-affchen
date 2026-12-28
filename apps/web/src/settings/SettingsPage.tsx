import { PageTitle } from '../PageTitle';
import { useTranslation } from 'react-i18next';
import { AccountSection } from '../account/AccountSection';
import { ClaudeRow } from '../connector/ClaudeRow';
import { IS_APP } from '../platform/shell';
import { useLive } from '../store/useLive';
import { SyncSection } from '../sync/SyncSection';
import { formatHour } from './hours';
import { IconTile, NavRow, RowGroup, RowText } from './rows';
import { shortcutsStore } from '../a11y/shortcutsStore';
import { usePageTitle } from '../pageTitle';

/** Overview of the settings. Rows with a stored value show it, so many visits end here. */
export function SettingsPage() {
  const { t } = useTranslation();
  usePageTitle(t('settings.title'));
  const user = useLive((s) => s.settings.getUser(), []);
  const lastBackup = useLive((s) => s.settings.getLastBackupAt(), []);
  const backupAt = lastBackup.status === 'ready' ? lastBackup.value : undefined;
  return (
    <section className="flex flex-col gap-6">
      <PageTitle title={t('settings.title')} />
      <AccountSection />
      <SyncSection />
      <RowGroup title={t('settings.group.study')}>
        <NavRow
          to="/presets"
          icon="sliders"
          title={t('settings.presets')}
          hint={t('settings.presetsHint')}
        />
        <NavRow
          to="/einstellungen/lerntag"
          icon="clock"
          title={t('settings.studyDay.title')}
          hint={
            user.status === 'ready'
              ? t('settings.studyDay.current', { time: formatHour(t, user.value.dayStartHour) })
              : t('settings.studyDay.intro')
          }
        />
        {IS_APP && (
          <NavRow
            to="/einstellungen/erinnerung"
            icon="clock"
            title={t('reminder.title')}
            hint={t('reminder.intro')}
          />
        )}
        <NavRow
          to="/einstellungen/verknuepfungsarten"
          icon="link"
          title={t('links.kinds.title')}
          hint={t('settings.linkKindsHint')}
        />
        <NavRow
          to="/einstellungen/kartentypen"
          icon="sparkles"
          title={t('demo.title')}
          hint={t('demo.rowHint')}
        />
      </RowGroup>
      <RowGroup title={t('settings.group.app')}>
        <NavRow
          to="/einstellungen/aussehen"
          icon="palette"
          title={t('settings.appearance.title')}
          hint={t('settings.appearance.rowHint')}
        />
        <NavRow
          to="/einstellungen/sicherung"
          icon="shield"
          title={t('backup.pageTitle')}
          hint={
            backupAt
              ? t('settings.backupLast', {
                  date: new Date(backupAt).toLocaleDateString('de-DE', { dateStyle: 'medium' }),
                })
              : t('settings.backupHint')
          }
        />
        <NavRow
          to="/daten"
          icon="arrowLeftRight"
          title={t('data.title')}
          hint={t('settings.dataHint')}
        />
        <ClaudeRow />
      </RowGroup>
      <RowGroup title={t('settings.group.help')}>
        <button
          type="button"
          onClick={() => shortcutsStore.set(true)}
          className="ka-row ka-keyboard-only cursor-pointer text-left"
        >
          <IconTile name="keyboard" />
          <RowText title={t('shortcuts.title')} hint={t('shortcuts.rowHint')} />
        </button>
        <NavRow
          to="/fehlerbericht"
          icon="bug"
          title={t('settings.errorReport')}
          hint={t('settings.errorReportHint')}
        />
        <NavRow to="/impressum" icon="info" title={t('settings.impressum')} />
        <NavRow to="/datenschutz" icon="scale" title={t('settings.datenschutz')} />
      </RowGroup>
      <p className="text-center text-sm text-muted" data-testid="app-version">
        {t('settings.version', { version: __APP_VERSION__ })}
      </p>
    </section>
  );
}
