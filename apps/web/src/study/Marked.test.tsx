import { configure, render, screen, waitFor } from '@testing-library/react';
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
import { addBasicNote } from './testUtils';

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
  return render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
}

async function setup() {
  const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, { overrides: { selection: 'all', order: 'fixed' } });
  const a = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
  const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
  return { deck, a: a.cards[0]!, b: b.cards[0]! };
}

const flagsOf = async (id: string) => (await store.cards.get(id))!.flags ?? [];

describe('marking cards while studying', () => {
  it('marks with the button and the key m, without moving on or changing the schedule', async () => {
    const user = userEvent.setup();
    const { deck, a } = await setup();
    await renderAt(`/study/${deck.id}`);
    await screen.findByText('Frage A');
    const button = await screen.findByRole('button', { name: 'Karte markieren' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(await flagsOf(a.id)).toEqual(['marked']);
    expect((await store.cards.get(a.id))!.schedule).toEqual(a.schedule);
    expect(await store.reviews.listByCard(a.id)).toEqual([]);
    expect(screen.getByText('Frage A')).toBeVisible();
    await user.keyboard('m');
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'));
    expect(await flagsOf(a.id)).toEqual([]);
  });

  it('keeps a note on the mark, also when the next card comes before "Fertig"', async () => {
    const user = userEvent.setup();
    const { deck, a } = await setup();
    await renderAt(`/study/${deck.id}`);
    await screen.findByText('Frage A');
    expect(screen.queryByRole('button', { name: 'Notiz ergänzen' })).toBeNull();
    await user.keyboard('m');
    await user.click(await screen.findByRole('button', { name: 'Notiz ergänzen' }));
    // letters are text here, not shortcuts
    await user.type(screen.getByLabelText('Frage oder Fehler zu dieser Karte'), 'Bzms 1');
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    await user.click(await screen.findByRole('button', { name: /^Gewusst/ }));
    await screen.findByText('Frage B');
    await waitFor(async () => expect((await store.cards.get(a.id))!.markNote).toBe('Bzms 1'));
    expect(await flagsOf(a.id)).toEqual(['marked']);
  });

  it('does not give away the note before it is opened', async () => {
    const user = userEvent.setup();
    const { deck, a } = await setup();
    await store.cards.update(a.id, { flags: ['marked'], markNote: 'Antwort A stimmt nicht' });
    await renderAt(`/study/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: 'Notiz ansehen' }));
    expect(screen.getByLabelText('Frage oder Fehler zu dieser Karte')).toHaveValue(
      'Antwort A stimmt nicht',
    );
  });

  it('studies only the marked cards of the deck, started from the deck page', async () => {
    const user = userEvent.setup();
    const { deck, b } = await setup();
    // A flag from Anki counts as a mark; a suspended card is never studied.
    await store.cards.update(b.id, { flags: ['anki:red'] });
    const c = await addBasicNote(store, deck, 'Frage C', 'Antwort C');
    await store.cards.update(c.cards[0]!.id, { flags: ['marked'], suspended: true });
    await renderAt(`/decks/${deck.id}`);
    await user.click(await screen.findByRole('link', { name: '1 markierte Karte lernen' }));
    await screen.findByText('Frage B');
    expect(screen.getByTestId('study-progress')).toHaveTextContent('Karte 1 von 1');
  });

  it('says so when nothing is marked', async () => {
    const { deck } = await setup();
    await renderAt(`/study/${deck.id}?list=marked`);
    await screen.findByText('In diesem Stapel gibt es gerade keine markierten Karten zum Lernen.');
  });

  it('does not offer an interrupted marked session to another card list', async () => {
    const { deck, a } = await setup();
    await store.cards.update(a.id, { flags: ['marked'] });
    const first = await renderAt(`/study/${deck.id}?list=marked`);
    await screen.findByText('Frage A');
    first.unmount();
    await renderAt(`/study/${deck.id}?list=mock:none`);
    await screen.findByText('Gerade ist nichts fällig.');
  });
});
