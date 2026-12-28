import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryHistory } from '@tanstack/react-router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import type { Deck, KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { openMore } from '../notes/testHarness';
import { addBasicNote } from './testUtils';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;
let deck: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  deck = await store.decks.create({ parentId: null, name: 'Pflanzen' });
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
  return router;
}

const list = () => screen.findByTestId('note-list');
const view = () => screen.findByTestId('card-view');

describe('looking at the cards of a deck', () => {
  it('opens from the list, reveals and browses by keyboard, and changes no learning state', async () => {
    const user = userEvent.setup();
    const a = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    await renderAt(`/decks/${deck.id}`);
    await user.click(within(await list()).getByRole('link', { name: 'Frage A' }));
    expect(await view()).toHaveTextContent('Frage A');
    expect(await view()).not.toHaveTextContent('Antwort A');
    expect(screen.queryByRole('group', { name: /Wie gut/ })).toBeNull();

    await user.keyboard(' ');
    expect(await view()).toHaveTextContent('Antwort A');
    await user.keyboard(' ');
    await waitFor(async () => expect(await view()).toHaveTextContent('Frage B'));
    expect(await view()).not.toHaveTextContent('Antwort B');
    await user.keyboard('{ArrowLeft}');
    await waitFor(async () => expect(await view()).toHaveTextContent('Frage A'));
    expect(await view()).not.toHaveTextContent('Antwort A');

    for (const card of [a.cards[0]!, b.cards[0]!]) {
      expect(await store.cards.get(card.id)).toEqual(card);
      expect(await store.reviews.listByCard(card.id)).toEqual([]);
    }
  });

  it('returns to the same card after editing it', async () => {
    const user = userEvent.setup();
    await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    await renderAt(`/decks/${deck.id}/ansehen?karte=${b.cards[0]!.id}`);
    await view();
    await user.click(screen.getByRole('link', { name: 'Bearbeiten' }));
    await user.type(await screen.findByLabelText('Vorderseite'), ' neu');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await view()).toHaveTextContent('Frage B neu');
    expect(screen.getByTestId('card-view-position')).toHaveTextContent('Karte 2 von 2');
  });

  it('shows an unsaved card in the preview without storing anything', async () => {
    const user = userEvent.setup();
    await renderAt(`/decks/${deck.id}/notes/new`);
    // Incomplete input is explained instead of showing an empty card.
    await openMore(user);
    await user.click(screen.getByRole('button', { name: 'Vorschau' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Vorderseite');
    await user.type(screen.getByLabelText('Vorderseite'), 'Neue Frage');
    await openMore(user);
    await user.click(screen.getByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Vorschau' }));
    const dialog = await screen.findByTestId('draft-preview');
    expect(dialog).toHaveTextContent('Neue Frage');
    expect(dialog).toHaveTextContent('Karte 1 von 2');
    // The preview is a dialog itself; tapping its card still turns it over.
    await user.click(within(dialog).getByText('Neue Frage'));
    expect(within(dialog).getByTestId('card-view')).toHaveClass('ka-card-flip');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('draft-preview')).toBeNull());
    expect(screen.getByLabelText('Vorderseite')).toHaveValue('Neue Frage');
    expect(await store.notes.listByDecks([deck.id])).toEqual([]);
  });

  it('studies the cards of a single note from the list and leads back to it', async () => {
    const user = userEvent.setup();
    await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    await renderAt(`/decks/${deck.id}`);
    await user.click(within(await list()).getByRole('button', { name: 'Optionen für Frage B' }));
    await user.click(screen.getByRole('link', { name: 'Frage B lernen' }));
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 1');
    expect(screen.getByTestId('study-card')).toHaveTextContent('Frage B');
    await user.keyboard(' 2');
    await waitFor(async () =>
      expect(await store.reviews.listByCard(b.cards[0]!.id)).toHaveLength(1),
    );
    expect(await screen.findByText('1 Karte gelernt.')).toBeVisible();
    for (const link of screen.getAllByRole('link', { name: 'Zurück zum Stapel' })) {
      expect(link).toHaveAttribute('href', `/decks/${deck.id}`);
    }
  });
});

it('keeps the links of a card out of the preview, they would leave the open editor', async () => {
  const user = userEvent.setup();
  const a = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
  const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
  await store.links.create({ fromNoteId: a.note.id, to: { noteId: b.note.id }, kind: 'seeAlso' });
  await renderAt(`/decks/${deck.id}/ansehen?karte=${a.note.id}`);
  await view();
  await user.keyboard(' ');
  // The view shows them like a session does.
  expect(await screen.findByTestId('links-box')).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Bearbeiten' }));
  await openMore(user);
  await user.click(screen.getByRole('button', { name: 'Vorschau' }));
  const dialog = await screen.findByTestId('draft-preview');
  await user.click(within(dialog).getByRole('button', { name: 'Aufdecken' }));
  expect(dialog).toHaveTextContent('Antwort A');
  expect(within(dialog).queryByTestId('links-box')).toBeNull();
});

it('shows the cards of an archived deck without offering to study them', async () => {
  await addBasicNote(store, deck, 'Frage A', 'Antwort A');
  await store.decks.update(deck.id, { archived: true });
  await renderAt(`/decks/${deck.id}`);
  expect(await list()).toHaveTextContent('Frage A');
  expect(await screen.findByTestId('deck-page-counts')).toHaveTextContent('1 Karte');
  expect(screen.queryByRole('link', { name: /lernen/i })).toBeNull();
  expect(screen.queryByTestId('deck-today')).toBeNull();
});

describe('head of a deck', () => {
  it('edits the deck through its icon and keeps the way back in the header', async () => {
    const user = userEvent.setup();
    await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    await renderAt(`/decks/${deck.id}`);
    const header = screen.getByRole('banner');
    expect(
      await within(header).findByRole('link', { name: 'Zurück zu den Stapeln' }),
    ).toBeVisible();
    await user.click(await screen.findByRole('button', { name: /^Pflanzen: Name, Farbe/ }));
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Botanik');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('heading', { name: 'Botanik' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('card list', () => {
  it('moves a card to another deck and keeps its learning state', async () => {
    const user = userEvent.setup();
    const other = await store.decks.create({ parentId: null, name: 'Tiere' });
    const { note, cards } = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    const learned = { ...cards[0]!.schedule, reps: 3, stability: 12 };
    await store.cards.setSchedule(cards[0]!.id, learned);
    await renderAt(`/decks/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: 'Optionen für Frage A' }));
    await user.click(screen.getByRole('button', { name: 'Anderer Stapel' }));
    const dialog = screen.getByRole('dialog', { name: 'In anderen Stapel verschieben' });
    await user.selectOptions(within(dialog).getByLabelText('Zielstapel'), 'Tiere');
    await user.click(within(dialog).getByRole('button', { name: 'Verschieben' }));
    expect(await screen.findByText('„Frage A“ liegt jetzt in „Tiere“.')).toBeVisible();
    expect((await store.notes.get(note.id))!.deckId).toBe(other.id);
    expect((await store.cards.get(cards[0]!.id))!.schedule).toEqual(learned);
  });

  it('names cards by their question when they share the line above it', async () => {
    for (const n of [1, 2, 3]) await addBasicNote(store, deck, `Kapitel\n\nFrage ${n}`, 'x');
    await renderAt(`/decks/${deck.id}`);
    for (const n of [1, 2, 3]) {
      expect(within(await list()).getByRole('link', { name: `Frage ${n}` })).toBeVisible();
    }
  });

  it('says how many cards there are, what is up today and what waits', async () => {
    await store.decks.update(deck.id, { overrides: { newPerDay: 1 } });
    for (const n of [1, 2, 3]) await addBasicNote(store, deck, `Frage ${n}`, 'x');
    await renderAt(`/decks/${deck.id}`);
    expect(await screen.findByTestId('deck-page-counts')).toHaveTextContent('3 Karten');
    expect(screen.getByTestId('deck-today')).toHaveTextContent('0 fällig · 1 neu');
    expect(screen.getByTestId('deck-today')).toHaveTextContent('2 weitere Karten warten');
  });

  it('adds no line about today when "Lernen" brings every card of the deck', async () => {
    await store.decks.update(deck.id, { overrides: { newPerDay: 1, selection: 'all' } });
    for (const n of [1, 2, 3]) await addBasicNote(store, deck, `Frage ${n}`, 'x');
    await renderAt(`/decks/${deck.id}`);
    expect(await screen.findByTestId('deck-page-counts')).toHaveTextContent('3 Karten');
    expect(await screen.findByRole('link', { name: /lernen/i })).toBeVisible();
    expect(screen.queryByTestId('deck-today')).toBeNull();
  });
});
