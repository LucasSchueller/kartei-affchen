import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiError } from '@kartei/core';
import { MascotToggle } from './theme/mascot';
import { ThemeToggle } from './theme/ThemeToggle';

export interface AppProps {
  /** Set when a new service worker is waiting; the user decides when to reload. */
  updateReady?: boolean;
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
  databaseChanged = false,
  fatal = null,
  onReload,
  children,
}: AppProps) {
  const { t } = useTranslation();
  const reload = onReload ?? (() => window.location.reload());
  const notice = databaseChanged
    ? 'update.databaseChanged'
    : updateReady
      ? 'update.available'
      : null;
  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 px-5 pt-6 pb-32">
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col">
          <h1 className="text-[32px] leading-tight font-semibold">{t('app.title')}</h1>
          <p className="text-secondary">{t('app.subtitle')}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ThemeToggle />
          <MascotToggle />
        </div>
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
      <main className="flex-1">{children}</main>
    </div>
  );
}
