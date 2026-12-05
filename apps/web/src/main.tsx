import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './App';
import { initI18n } from './i18n';
import { setupPwa, type PwaHandle } from './pwa';
import './styles.css';

function Root({ i18n }: { i18n: Awaited<ReturnType<typeof initI18n>> }) {
  const [updateReady, setUpdateReady] = useState(false);
  const [pwa] = useState<PwaHandle>(() => setupPwa(() => setUpdateReady(true)));
  return (
    <I18nextProvider i18n={i18n}>
      <App updateReady={updateReady} onReload={pwa.reload} />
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
