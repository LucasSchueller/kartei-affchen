import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { useLive } from '../store/useLive';
import { backupReminderDue } from './backupReminder';

/**
 * Quiet hint on the home page when unsaved reviews are older than `backupReminderDays`
 * (plan M4 F12, risk R5). Goes away as soon as a backup is recorded: `useLive` re-runs the
 * query after `setLastBackupAt`.
 */
export function BackupReminder() {
  const { t } = useTranslation();
  // The clock moves on without writes, so the check also re-runs every few minutes.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 5 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  // `tick` only forces a re-run; the query reads the clock itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const due = useLive((s) => backupReminderDue(s, new Date()), [tick]);
  if (due.status !== 'ready' || !due.value) return null;
  return (
    <div
      className="ka-notice flex flex-wrap items-center justify-between gap-2"
      role="status"
      data-testid="backup-reminder"
    >
      <span className="text-sm">{t('backup.reminder.text')}</span>
      <Link to="/einstellungen/sicherung" className="ka-btn ka-btn--secondary ka-btn--compact">
        {t('backup.reminder.action')}
      </Link>
    </div>
  );
}
