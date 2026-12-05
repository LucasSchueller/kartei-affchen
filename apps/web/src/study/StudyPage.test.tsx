import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from './testUtils';

// The first render loads the scheduler (WASM-free but large); CI machines can be slow.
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

describe('study page', () => {
  it('shows front, reveals the back and saves a rating via button', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie', color: '#1d4ed8' });
    const { cards } = await addBasicNote(store, deck, 'Hauptstadt?', '**Berlin**');
    await renderAt(`/study/${deck.id}`);

    const user = userEvent.setup();
    expect(await screen.findByText('Hauptstadt?')).toBeInTheDocument();
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(within(screen.getByTestId('study-back')).getByText('Berlin')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Gut.*Min\./ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Gut/ }));

    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.rating).toBe(3);
  });

  it('supports keyboard shortcuts and swaps the faces of a reverse card', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'Vorne', 'Hinten', true);
    const [fwd, rev] = [1, 2].map((o) => cards.find((c) => c.ordinal === o)!);
    await store.cards.update(fwd!.id, { suspended: true });
    await renderAt(`/study/${deck.id}`);

    const user = userEvent.setup();
    expect(await screen.findByText('Hinten')).toBeInTheDocument();
    await user.keyboard('1');
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    await user.keyboard(' ');
    await screen.findByTestId('study-back');
    await user.keyboard('1');
    await waitFor(() => expect(screen.queryByTestId('study-back')).not.toBeInTheDocument());
    await user.keyboard(' ');
    expect(within(await screen.findByTestId('study-back')).getByText('Vorne')).toBeInTheDocument();
    await user.keyboard('4');
    await waitFor(async () => expect(await store.reviews.listByCard(rev!.id)).toHaveLength(2));
    const ratings = (await store.reviews.listByCard(rev!.id)).map((l) => l.rating);
    expect(ratings.sort()).toEqual([1, 4]);
  });

  it('shows the due and new counts in the deck tree with a study link', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    await addBasicNote(store, deck, 'a', 'b');
    await addBasicNote(store, deck, 'c', 'd');
    await renderAt('/decks');
    expect(await screen.findByText('0 fällig, 2 neu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anatomie lernen' })).toHaveAttribute(
      'href',
      `/study/${deck.id}`,
    );
  });
});
