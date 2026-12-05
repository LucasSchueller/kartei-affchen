import { render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { createSessionController } from '@kartei/session';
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
});

const counts = () => expect(screen.getByTestId('deck-counts'));

it('updates the deck counters live after adding a card and after a review', async () => {
  const deck = await store.decks.create({ parentId: null, name: 'Zähler' });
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
  await waitFor(() => counts().toHaveTextContent('0 fällig · 0 neu'));

  const { cards } = await addBasicNote(store, deck, 'Front', 'Back');
  await waitFor(() => counts().toHaveTextContent('0 fällig · 1 neu'));

  // A write to the card alone (no new note, no log) must also be noticed.
  await store.cards.update(cards[0]!.id, { suspended: true });
  await waitFor(() => counts().toHaveTextContent('0 fällig · 0 neu'));
  await store.cards.update(cards[0]!.id, { suspended: false });
  await waitFor(() => counts().toHaveTextContent('0 fällig · 1 neu'));

  const session = createSessionController({ store, rootDeckId: deck.id });
  await session.open();
  session.reveal();
  await session.rate(2);
  session.dispose();
  expect((await store.cards.get(cards[0]!.id))!.schedule.reps).toBe(1);
  await waitFor(() => counts().toHaveTextContent('0 fällig · 0 neu'));
});
