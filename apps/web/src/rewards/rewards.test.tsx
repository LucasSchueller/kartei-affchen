import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from '../study/testUtils';

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
  window.localStorage.clear();
});

async function renderAt(path: string) {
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

it('collects a banana while studying and shows it on the start page and in the collection', async () => {
  const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, {
    overrides: { selection: 'all', failedHandling: 'none', offScheduleRunsAffectFsrs: false },
  });
  await addBasicNote(store, deck, 'Frage 1', 'Antwort 1');
  await renderAt(`/study/${deck.id}`);
  const user = userEvent.setup();
  await screen.findByText('Frage 1');
  await user.keyboard(' ');
  await screen.findByTestId('study-back');
  await user.keyboard('2');
  await user.click(await screen.findByRole('link', { name: 'Zu den Stapeln' }));

  const link = await screen.findByRole('link', { name: '1 Banane heute' });
  await user.click(link);
  expect(await screen.findByTestId('bananas')).toHaveTextContent('1 Banane');
  expect(screen.getByText('Noch 24 Bananen bis zum nächsten Level')).toBeInTheDocument();
  const badge = document.querySelector<HTMLElement>('[data-badge="days"]')!;
  expect(within(badge).getByRole('img', { name: '0 von 5 Sternen' })).toBeInTheDocument();
});

it('can be switched off', async () => {
  await renderAt('/einstellungen/aussehen');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('checkbox', { name: /^Belohnungen anzeigen/ }));
  await user.click(screen.getByRole('link', { name: 'Stapel' }));
  await screen.findByText('Hallo!');
  expect(screen.queryByTestId('rewards-link')).not.toBeInTheDocument();

  await user.click(screen.getByRole('link', { name: 'Einstellungen' }));
  await user.click(await screen.findByRole('link', { name: /^Aussehen/ }));
  await user.click(await screen.findByRole('checkbox', { name: /^Belohnungen anzeigen/ }));
  await user.click(screen.getByRole('link', { name: 'Stapel' }));
  expect(await screen.findByTestId('rewards-link')).toBeInTheDocument();
});

it('lets the monkey answer a tap', async () => {
  await renderAt('/decks');
  await userEvent.click(await screen.findByRole('button', { name: 'Äffchen anstupsen' }));
  expect(screen.getByRole('heading', { name: 'Huiii!' })).toBeInTheDocument();
});
