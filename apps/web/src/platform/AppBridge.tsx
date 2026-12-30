import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { reportAppReady } from './appUpdate';
import { incomingFile } from './incomingFile';
import { listenForBack, listenForFiles, reminderDeps } from './native';
import { planReminders, readReminder } from './reminder';

/** So long the app must stay up before a new version counts as working (ADR 0043). */
const SETTLED_MS = 3_000;

/** Connects the packaged app with the device: received files, back button, reminders. */
export default function AppBridge({ openImport }: { openImport: () => void }) {
  const { t } = useTranslation();
  const store = useStore();
  const [failed, setFailed] = useState(false);
  const open = useRef(openImport);
  useEffect(() => {
    open.current = openImport;
  }, [openImport]);

  // This component only lives while the database is open and no error view replaced the app.
  useEffect(() => {
    const timer = setTimeout(reportAppReady, SETTLED_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const show = (): void => {
      if (incomingFile.get() === null) return;
      setFailed(false);
      open.current();
    };
    const stop = [
      incomingFile.subscribe(show),
      listenForFiles(() => setFailed(true)),
      listenForBack(),
    ];
    show();
    return () => {
      for (const s of stop) s();
    };
  }, []);

  useEffect(() => {
    // On every change between foreground and background: whoever studied today is not reminded
    // today, and the plan always reaches two weeks ahead.
    const plan = (): void => {
      planReminders(readReminder(localStorage), reminderDeps(store, reminderText(t))).catch(
        (e: unknown) => logger.warn('planning reminders failed', { err: e }),
      );
    };
    plan();
    document.addEventListener('visibilitychange', plan);
    return () => document.removeEventListener('visibilitychange', plan);
  }, [store, t]);

  if (!failed) return null;
  return (
    <div role="alert" className="ka-notice flex items-center gap-3">
      <span className="min-w-0 flex-1">{t('shell.fileFailed')}</span>
      <button type="button" className="ka-btn ka-btn--secondary" onClick={() => setFailed(false)}>
        {t('appError.dismiss')}
      </button>
    </div>
  );
}

export const reminderText = (t: (key: string) => string) => ({
  title: t('reminder.notification.title'),
  body: t('reminder.notification.body'),
  channel: t('reminder.title'),
});
