import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiError } from '@kartei/core';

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
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 p-4">
      <header className="flex flex-col">
        <h1 className="text-3xl font-bold text-amber-800">{t('app.title')}</h1>
        <p className="text-stone-700">{t('app.subtitle')}</p>
      </header>
      {fatal && (
        <div role="status" className="flex flex-col gap-2 rounded-lg bg-amber-100 p-3">
          <strong>{t(`errors.${fatal.code}.title`)}</strong>
          <span>{t(`errors.${fatal.code}.body`)}</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={reload}
              className="rounded bg-amber-700 px-3 py-1 text-white hover:bg-amber-800"
            >
              {t('update.reload')}
            </button>
            <a href="/fehlerbericht" className="text-amber-800 underline">
              {t('errorReport.show')}
            </a>
          </div>
        </div>
      )}
      {notice && !fatal && (
        <div role="status" className="flex items-center gap-3 rounded-lg bg-amber-100 p-3">
          <span>{t(notice)}</span>
          <button
            type="button"
            onClick={reload}
            className="rounded bg-amber-700 px-3 py-1 text-white hover:bg-amber-800"
          >
            {t('update.reload')}
          </button>
        </div>
      )}
      <main className="flex-1">{children}</main>
    </div>
  );
}
