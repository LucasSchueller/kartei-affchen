import './zod-config';
import { StrictMode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import type { KarteiError } from '@kartei/core';
import { AccountProvider } from './account/AccountProvider';
import { App } from './App';
import { ErrorBoundary } from './errors/ErrorBoundary';
import { installGlobalHandlers } from './errors/globalHandlers';
import { initI18n } from './i18n';
import { setupPwa, type PwaHandle } from './pwa';
import { AppRouter, createAppRouter } from './router';
import { StoreProvider } from './store/StoreProvider';
import { SyncProvider } from './sync/SyncProvider';
import { initReading } from './theme/reading';
import { initTheme } from './theme/ThemeToggle';
import { initMotion } from './theme/motion';
import './styles.css';

initTheme();
initReading();
initMotion();
installGlobalHandlers();
const router = createAppRouter();

function Root({ i18n }: { i18n: Awaited<ReturnType<typeof initI18n>> }) {
  const [updateReady, setUpdateReady] = useState(false);
  const [fatal, setFatal] = useState<KarteiError | null>(null);
  const [pwa] = useState<PwaHandle>(() => setupPwa(() => setUpdateReady(true)));
  const onFatal = useCallback((e: KarteiError) => setFatal(e), []);
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary scope="shell">
        <App updateReady={updateReady} fatal={fatal} onReload={pwa.reload}>
          <StoreProvider onFatal={onFatal}>
            <AccountProvider>
              <SyncProvider onUpdateRequired={pwa.checkForUpdate}>
                <AppRouter router={router} />
              </SyncProvider>
            </AccountProvider>
          </StoreProvider>
        </App>
      </ErrorBoundary>
    </I18nextProvider>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
void initI18n().then((i18n) => {
  createRoot(container).render(
    <StrictMode>
      <Root i18n={i18n} />
    </StrictMode>,
  );
});
