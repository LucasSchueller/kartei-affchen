import { cleanup, configure, render, screen, within } from '@testing-library/react';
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
import { swapRoles } from './pair';
import { addBasicNote } from './testUtils';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  cleanup();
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

describe('pair quiz', () => {
  it('shows question and solution at once, counts and writes nothing', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    const sub = await store.decks.create({ parentId: deck.id, name: 'Klappen' });
    const a = await addBasicNote(store, deck, 'Frage eins', 'Antwort eins');
    const b = await addBasicNote(store, sub, 'Frage zwei', 'Antwort zwei');
    const c = await addBasicNote(store, sub, 'Frage drei', 'Antwort drei');
    await store.cards.update(c.cards[0]!.id, { suspended: true });
    await renderAt(`/zu-zweit/${deck.id}`);
    const user = userEvent.setup();

    const card = await screen.findByTestId('pair-card');
    expect(within(card).getByText(/Frage/)).toBeInTheDocument();
    expect(within(card).getByTestId('study-back')).toHaveTextContent(/Antwort/);
    expect(screen.getByTestId('pair-progress')).toHaveTextContent('Karte 1 von 2');
    await user.click(screen.getByRole('button', { name: 'Gewusst' }));
    await user.click(screen.getByRole('button', { name: 'Nicht gewusst' }));
    expect(screen.getByTestId('pair-result')).toHaveTextContent(
      'Gewusst: 1 · Nicht gewusst: 1 · Übersprungen: 0',
    );
    for (const n of [a, b]) {
      expect(await store.reviews.listByCard(n.cards[0]!.id)).toHaveLength(0);
      expect((await store.cards.get(n.cards[0]!.id))!.schedule.status).toBe('new');
    }
  });

  it('is reachable from the study menu and says so when there is nothing to ask', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Leer' });
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Auswahl' }));
    await user.click(screen.getByRole('link', { name: 'Zu zweit abfragen' }));
    expect(await screen.findByText(/noch keine Karten zum Abfragen/)).toBeInTheDocument();
  });

  it('hints at swapping roles every n cards', () => {
    expect([0, 1, 5, 6, 10].map((i) => swapRoles(i, 5))).toEqual([false, false, true, false, true]);
    expect(swapRoles(5, 0)).toBe(false);
  });
});
