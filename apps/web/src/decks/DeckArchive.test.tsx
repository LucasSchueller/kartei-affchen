import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryHistory } from '@tanstack/react-router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from '../study/testUtils';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
});

describe('archiving decks', () => {
  it('hides the subtree, stops counting it and brings it back', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Altes' });
    const child = await store.decks.create({ parentId: deck.id, name: 'Darunter' });
    await addBasicNote(store, child, 'Frage', 'Antwort');
    const i18n = await initI18n();
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/decks'] }));
    render(
      <I18nextProvider i18n={i18n}>
        <App>
          <StoreProvider store={store}>
            <AppRouter router={router} />
          </StoreProvider>
        </App>
      </I18nextProvider>,
    );
    await screen.findByRole('link', { name: 'Darunter' });
    await user.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    await user.click(screen.getByRole('button', { name: 'Altes bearbeiten' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Stapel archivieren' }),
    );
    await screen.findByText('Archiviert (1)');
    expect(screen.queryByRole('link', { name: 'Darunter' })).toBeNull();
    expect((await store.decks.get(deck.id))!.archived).toBe(true);

    await user.click(screen.getByText('Archiviert (1)'));
    await user.click(screen.getByRole('button', { name: 'Altes hervorholen' }));
    await screen.findByRole('link', { name: 'Darunter' });
    await waitFor(() => expect(screen.queryByText('Archiviert (1)')).toBeNull());
  });
});
