import './zod-config';
import { lazy, StrictMode, Suspense, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import type { KarteiError } from '@kartei/core';
import { AccountProvider } from './account/AccountProvider';
import { captureConnectRequest } from './connector/pending';
import { App } from './App';
import { ErrorBoundary } from './errors/ErrorBoundary';
import { installGlobalHandlers } from './errors/globalHandlers';
import { logger } from './errors/logger';
import { showStartupError } from './errors/startupError';
import { initI18n } from './i18n';
import { setupPwa, type PwaHandle } from './pwa';
import { AppRouter, createAppRouter } from './router';
import { StoreProvider } from './store/StoreProvider';
import { SyncProvider } from './sync/SyncProvider';
import { initReading } from './theme/reading';
import { initTheme } from './theme/ThemeChoice';
import { initMotion } from './theme/motion';
import { ignoreSkippedTransitions } from './theme/transitions';
import './styles.css';

initTheme();
initReading();
initMotion();
ignoreSkippedTransitions();
installGlobalHandlers();
// Before the router reads the address: it would rewrite values such as a purely numeric `state`.
captureConnectRequest(window.location, window.history);
const router = createAppRouter();
const AppBridge = __APP_SHELL__ ? lazy(() => import('./platform/AppBridge')) : null;
const BrowserLoginReturn = __APP_SHELL__
  ? lazy(() => import('./platform/BrowserLoginReturn'))
  : null;
const afterBrowserLogin = (): void => {
  // Confirming a change in the account settings stays there.
  if (router.state.location.pathname === '/anmelden') {
    void router.navigate({ to: '/einstellungen' });
  }
};
const openImport = (): void => void router.navigate({ to: '/daten' });

function Root({ i18n }: { i18n: Awaited<ReturnType<typeof initI18n>> }) {
  const [updateReady, setUpdateReady] = useState(false);
  const [fatal, setFatal] = useState<KarteiError | null>(null);
  const [needsApp, setNeedsApp] = useState<string | null>(null);
  const [pwa] = useState<PwaHandle>(() => setupPwa(() => setUpdateReady(true), setNeedsApp));
  const onFatal = useCallback((e: KarteiError) => setFatal(e), []);
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary scope="shell">
        <App updateReady={updateReady} needsApp={needsApp} fatal={fatal} onReload={pwa.reload}>
          <StoreProvider onFatal={onFatal}>
            {AppBridge && (
              <Suspense fallback={null}>
                <AppBridge openImport={openImport} />
              </Suspense>
            )}
            <AccountProvider>
              {BrowserLoginReturn && (
                <Suspense fallback={null}>
                  <BrowserLoginReturn onSignedIn={afterBrowserLogin} />
                </Suspense>
              )}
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
const startupFailed = (err: unknown): void => {
  logger.error('app stopped', { err });
  showStartupError(container);
};
// The packaged app needs its session before anything asks the server.
const ready = __APP_SHELL__
  ? import('./platform/native').then((m) => m.startApp())
  : Promise.resolve();
ready.then(initI18n).then((i18n) => {
  // Reached only if even the error view of the outer boundary fails; React then clears the page.
  createRoot(container, { onUncaughtError: startupFailed }).render(
    <StrictMode>
      <Root i18n={i18n} />
    </StrictMode>,
  );
}, startupFailed);
