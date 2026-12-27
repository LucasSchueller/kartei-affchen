import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { planReminders, readReminder, writeReminder, type Reminder } from '../platform/reminder';
import { useStore } from '../store/StoreProvider';
import { SettingsCard, SwitchRow } from './rows';
import { SettingsShell } from './SettingsShell';

/** `/einstellungen/erinnerung`: daily study reminder, only in the packaged app. */
export function ReminderPage() {
  const { t } = useTranslation();
  const store = useStore();
  const [reminder, setReminder] = useState(() => readReminder(localStorage));
  const [denied, setDenied] = useState(false);
  const { error, run } = useAction('settings');

  const change = (next: Reminder): void => {
    setReminder(next);
    void run(async () => {
      writeReminder(localStorage, next);
      if (__APP_SHELL__) {
        const [{ reminderDeps }, { reminderText }] = await Promise.all([
          import('../platform/native'),
          import('../platform/AppBridge'),
        ]);
        const outcome = await planReminders(next, reminderDeps(store, reminderText(t)), true);
        setDenied(outcome === 'denied');
      }
    });
  };

  return (
    <SettingsShell title={t('reminder.title')} intro={t('reminder.intro')}>
      <div className="ka-card ka-list">
        <SwitchRow
          icon="clock"
          title={t('reminder.switch')}
          hint={t('reminder.switchHint')}
          checked={reminder.enabled}
          onChange={(enabled) => change({ ...reminder, enabled })}
        />
      </div>
      {reminder.enabled && (
        <SettingsCard icon="clock" title={t('reminder.time')} hint={t('reminder.timeHint')}>
          <input
            type="time"
            aria-label={t('reminder.time')}
            className="ka-input w-full max-w-48"
            value={reminder.time}
            onChange={(e) => {
              if (e.target.value !== '') change({ ...reminder, time: e.target.value });
            }}
          />
        </SettingsCard>
      )}
      {denied && (
        <p role="alert" className="ka-notice">
          {t('reminder.denied')}
        </p>
      )}
      <ActionErrorNotice error={error} lead={t('settings.saveError')} />
    </SettingsShell>
  );
}
