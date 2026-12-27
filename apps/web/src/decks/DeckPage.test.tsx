import { render, screen, waitFor, within } from '@testing-library/react';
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

describe('deck page', () => {
  it('shows the cards first and keeps the settings in a second view', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await addBasicNote(store, deck, 'Frage', 'Antwort');
    await renderAt(`/decks/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByTestId('note-list')).toBeInTheDocument();
    expect(await screen.findByText('0 fällig · 1 neu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lernen' })).toHaveAttribute(
      'href',
      `/study/${deck.id}`,
    );
    expect(screen.queryByTestId('settings-main')).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Lerneinstellungen' }));
    expect(await screen.findByTestId('settings-main')).toBeInTheDocument();
    expect(screen.queryByTestId('note-list')).not.toBeInTheDocument();
  });

  it('asks before deleting a card with the focus on cancel', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await addBasicNote(store, deck, 'Frage', 'Antwort');
    await renderAt(`/decks/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Optionen für Frage' }));
    await user.click(screen.getByRole('button', { name: 'Karte löschen' }));
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await store.notes.listByDecks([deck.id])).toHaveLength(1);
  });

  it('opens the share dialog for this deck and gives the focus back on Escape', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await renderAt(`/decks/${deck.id}`);
    const user = userEvent.setup();
    const share = await screen.findByRole('button', { name: 'Teilen' });
    await user.click(share);
    const dialog = screen.getByRole('dialog', { name: '„Herz“ teilen' });
    // The deck is fixed, so there is no choice of scope.
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Mit Lernstand' })).not.toBeChecked();
    // A stray click beside the dialog neither closes it nor breaks Escape.
    await user.click(document.querySelector('.ka-scrim')!);
    expect(dialog).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(share).toHaveFocus();
  });
});
