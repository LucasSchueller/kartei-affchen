import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiError } from '@kartei/core';
import { backgroundError } from './errors/backgroundError';
import { HeaderSlots } from './HeaderBack';
import { InstallHint } from './offline/InstallHint';
import { NeedsAppHint } from './offline/NeedsAppHint';
import { canOfferUpdate, useStudyRunning } from './offline/studyGate';

export interface AppProps {
  /** Set when a new service worker is waiting; the user decides when to reload. */
  updateReady?: boolean;
  /** Version that needs a new APK first (packaged app, ADR 0043). */
  needsApp?: string | null;
  /** Set when another tab upgraded the local database (onVersionChange). */
  databaseChanged?: boolean;
  /** Fatal storage event from `store.onFatal` (`version_change`, `blocked`): shows a hint. */
  fatal?: KarteiError | null;
  onReload?: () => void;
  children?: ReactNode;
}

/** Layout shell: header, update hints, page content. */
export function App({
  updateReady = false,
  needsApp = null,
  databaseChanged = false,
  fatal = null,
  onReload,
  children,
}: AppProps) {
  const { t } = useTranslation();
  const [back, setBack] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const places = useMemo(() => ({ back, end }), [back, end]);
  const studyRunning = useStudyRunning();
  const failedInBackground = useSyncExternalStore(backgroundError.subscribe, backgroundError.get);
  const reload = onReload ?? (() => window.location.reload());
  const notice = databaseChanged
    ? 'update.databaseChanged'
    : canOfferUpdate(updateReady, studyRunning)
      ? 'update.available'
      : null;
  return (
    <div className="ka-app mx-auto flex min-h-screen max-w-[640px] flex-col gap-6 px-6 pt-8 pb-32">
      <header className="ka-app-header">
        <span ref={setBack} className="contents" />
        <h1 className="text-base font-semibold text-secondary">{t('app.title')}</h1>
        <span ref={setEnd} className="ml-auto flex" />
      </header>
      {fatal && (
        <div role="status" className="flex flex-col gap-2 ka-notice">
          <strong>{t(`errors.${fatal.code}.title`)}</strong>
          <span>{t(`errors.${fatal.code}.body`)}</span>
          <div className="flex gap-3">
            <button type="button" onClick={reload} className="ka-btn ka-btn--primary">
              {t('update.reload')}
            </button>
            <a href="/fehlerbericht" className="ka-link">
              {t('errorReport.show')}
            </a>
          </div>
        </div>
      )}
      {notice && !fatal && (
        <div role="status" className="flex items-center gap-3 ka-notice">
          <span>{t(notice)}</span>
          <button type="button" onClick={reload} className="ka-btn ka-btn--primary">
            {t('update.reload')}
          </button>
        </div>
      )}
      {needsApp !== null && !notice && !fatal && !studyRunning && (
        <NeedsAppHint version={needsApp} />
      )}
      {failedInBackground && !fatal && !studyRunning && (
        <div role="status" className="flex flex-col gap-2 ka-notice">
          <span>{t('appError.background')}</span>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={reload} className="ka-btn ka-btn--secondary">
              {t('update.reload')}
            </button>
            <button
              type="button"
              onClick={backgroundError.dismiss}
              className="ka-btn ka-btn--secondary"
            >
              {t('appError.dismiss')}
            </button>
            <a href="/fehlerbericht" className="ka-link">
              {t('errorReport.show')}
            </a>
          </div>
        </div>
      )}
      {!studyRunning && !fatal && !notice && <InstallHint />}
      <main className="flex-1">
        <HeaderSlots places={places}>{children}</HeaderSlots>
      </main>
    </div>
  );
}
