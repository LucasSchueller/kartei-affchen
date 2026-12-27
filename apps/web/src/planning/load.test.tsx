import { render, screen } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { Deck, KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from '../study/testUtils';

let restore: () => void;
let store: KarteiStore;
let deck: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  for (let i = 0; i < 30; i += 1) await addBasicNote(store, deck, `Frage ${i}`, 'Antwort');
});

afterEach(() => {
  store.close();
  restore();
});

async function renderApp(path: string) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
}

describe('load forecast', () => {
  it('shows the coming minutes on the statistics page', async () => {
    await renderApp('/statistik');
    expect(await screen.findByText('So viel kommt auf dich zu')).toBeVisible();
    expect(await screen.findByTestId('load-mean')).toHaveTextContent('Minuten am Tag');
    expect(screen.getByTestId('load-table')).toBeInTheDocument();
  });

  it('warns on the planning page only when the budget is exceeded', async () => {
    await store.settings.updateUser({ defaultDailyMinutes: 1 });
    await renderApp('/planung?tab=kalender');
    expect(await screen.findByTestId('load-warning')).toHaveTextContent(
      'Mit weniger neuen Karten pro Tag bleibt es entspannter',
    );
  });

  it('stays quiet without a budget', async () => {
    await renderApp('/planung?tab=kalender');
    expect(await screen.findByRole('heading', { name: 'Planung' })).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByTestId('load-warning')).toBeNull();
  });
});
