import { useTranslation } from 'react-i18next';

export interface AppProps {
  /** Set when a new service worker is waiting; the user decides when to reload. */
  updateReady?: boolean;
  onReload?: () => void;
}

export function App({ updateReady = false, onReload }: AppProps) {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-4xl font-bold text-amber-800">{t('app.title')}</h1>
      <p className="text-lg text-stone-700">{t('app.subtitle')}</p>
      {updateReady && (
        <div role="status" className="mt-6 flex items-center gap-3 rounded-lg bg-amber-100 p-3">
          <span>{t('update.available')}</span>
          <button
            type="button"
            onClick={onReload}
            className="rounded bg-amber-700 px-3 py-1 text-white hover:bg-amber-800"
          >
            {t('update.reload')}
          </button>
        </div>
      )}
    </main>
  );
}
