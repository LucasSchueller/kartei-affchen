import { useTranslation } from 'react-i18next';
import { DayKindsEditor } from '../planning/DayKindsEditor';
import { dayKindViews } from '../planning/dayKinds';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { SettingsCard } from './rows';
import { SettingsShell } from './SettingsShell';
import { formatHour, HOURS } from './hours';

/** `/einstellungen/lerntag`: when the study day begins and how much time there is per day. */
export function StudyDayPage() {
  const { t } = useTranslation();
  const store = useStore();
  const user = useLive((s) => s.settings.getUser(), [], { critical: true });
  const { error, run } = useAction('settings');
  return (
    <SettingsShell title={t('settings.studyDay.title')} intro={t('settings.studyDay.intro')}>
      {user.status !== 'ready' ? (
        <p role="status">{t('store.loading')}</p>
      ) : (
        <>
          <SettingsCard
            icon="clock"
            title={t('settings.studyDay.start.title')}
            hint={t('settings.studyDay.start.hint')}
          >
            <select
              aria-label={t('settings.studyDay.start.title')}
              className="ka-input w-full max-w-48"
              value={user.value.dayStartHour}
              onChange={(e) => {
                const dayStartHour = Number(e.target.value);
                void run(() => store.settings.updateUser({ dayStartHour }));
              }}
            >
              {HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {formatHour(t, hour)}
                </option>
              ))}
            </select>
            <ActionErrorNotice error={error} lead={t('settings.saveError')} />
          </SettingsCard>
          <DayKindsEditor
            store={store}
            kinds={dayKindViews(user.value, t)}
            defaultMinutes={user.value.defaultDailyMinutes ?? null}
          />
        </>
      )}
    </SettingsShell>
  );
}
