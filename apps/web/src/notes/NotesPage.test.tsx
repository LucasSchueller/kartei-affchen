import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { builtinCardTypes } from '@kartei/card-types';
import { newId, type Deck, type KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';

let restore: () => void;
let store: KarteiStore;
let deck: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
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
  return { router };
}

type User = ReturnType<typeof userEvent.setup>;

/** From the card list into the editor of a card. */
async function openEditor(user: User, name: string) {
  await user.click(screen.getByRole('button', { name: `Optionen für ${name}` }));
  await user.click(screen.getByRole('link', { name: 'Bearbeiten' }));
}

async function fillNote(user: User, front: string, back: string) {
  await user.type(await screen.findByLabelText('Vorderseite'), front);
  await user.type(screen.getByLabelText('Rückseite'), back);
}

describe('notes', () => {
  it('creates a note with one card and lists it with its summary', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}`);
    expect(await screen.findByText('In diesem Stapel gibt es noch keine Karten.')).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Neue Karte' }));
    await fillNote(user, 'Herzminutenvolumen\nzweite Zeile', 'HZV = HF x SV');
    await user.type(screen.getByLabelText('Tags'), 'kreislauf, physiologie');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    const list = await screen.findByTestId('note-list');
    const item = within(list).getByRole('listitem');
    expect(within(item).getByRole('link', { name: 'Herzminutenvolumen' })).toBeVisible();
    expect(within(item).getByTestId('card-type')).toHaveTextContent('Basis');
    expect(item).not.toHaveTextContent('Karten');
    expect(item).toHaveTextContent('kreislauf');
    expect(item).toHaveTextContent('physiologie');

    const notes = await store.notes.listByDecks([deck.id]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: 'basic', tags: ['kreislauf', 'physiologie'] });
    expect(await store.cards.listByNotes([notes[0]!.id])).toHaveLength(1);
  });

  it('creates two cards with reverse and refuses an empty front', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    await user.click(await screen.findByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Vorderseite');
    expect(await store.notes.listByDecks([deck.id])).toHaveLength(0);

    await fillNote(user, 'Front', 'Back');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByTestId('note-list');
    const [note] = await store.notes.listByDecks([deck.id]);
    expect(await store.cards.listByNotes([note!.id])).toHaveLength(2);
    expect(screen.getByTestId('note-list')).toHaveTextContent('2 Karten');
  });

  it('shows a sanitized Markdown preview', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    await user.type(
      await screen.findByLabelText('Vorderseite'),
      '**fett** <script>window.x=1</script>',
    );
    const preview = within(screen.getByTestId('preview-front'));
    expect(preview.getByText('fett').tagName).toBe('STRONG');
    expect(screen.getByTestId('preview-front').querySelector('script')).toBeNull();
  });

  it('shows the preview only for formatted text and names the tools of each field', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    const front = await screen.findByLabelText('Vorderseite');
    expect(screen.queryByTestId('preview-front')).toBeNull();
    await user.type(front, 'Herz');
    // Plain text would only repeat the field.
    expect(screen.queryByTestId('preview-front')).toBeNull();
    await user.type(front, ' **Pumpe**');
    expect(screen.getByTestId('preview-front')).toHaveTextContent('Herz Pumpe');
    expect(screen.queryByTestId('preview-back')).toBeNull();
    const [tools] = screen.getAllByRole('group', { name: 'Einfügen in den Text' });
    for (const name of ['Bild einfügen', 'Foto aufnehmen', 'Glossar-Verweis']) {
      expect(within(tools!).getByRole('button', { name })).toBeVisible();
    }
  });

  it('edits keeping card ids and schedule; unchecking reverse soft-deletes card 2', async () => {
    const user = userEvent.setup();
    const created = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Alt', back: 'B', reverse: true },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [
        { ordinal: 1, key: 'fwd' },
        { ordinal: 2, key: 'rev' },
      ],
    );
    const fwd = created.cards.find((c) => c.ordinal === 1);
    const rev = created.cards.find((c) => c.ordinal === 2);
    const learned = { ...fwd!.schedule, reps: 3, stability: 12 };
    await store.cards.setSchedule(fwd!.id, learned);

    await renderApp(`/notes/${created.note.id}`);
    const front = await screen.findByLabelText('Vorderseite');
    expect(front).toHaveValue('Alt');
    await user.clear(front);
    await user.type(front, 'Neu');
    await user.click(screen.getByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByTestId('note-list');

    const cards = await store.cards.listByNotes([created.note.id]);
    expect(cards.map((c) => c.id)).toEqual([fwd!.id]);
    expect(cards[0]!.schedule).toMatchObject({ reps: 3, stability: 12 });
    expect(await store.cards.get(rev!.id)).toBeUndefined();
    expect((await store.notes.get(created.note.id))!.fields).toMatchObject({ front: 'Neu' });

    // Re-enabling restores the very same second card.
    await openEditor(user, 'Neu');
    await user.click(await screen.findByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByTestId('note-list');
    await waitFor(async () =>
      expect((await store.cards.listByNotes([created.note.id])).map((c) => c.id).sort()).toEqual(
        [fwd!.id, rev!.id].sort(),
      ),
    );
  });

  it('soft-deletes a note after confirmation', async () => {
    const user = userEvent.setup();
    await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Weg', back: 'B', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await renderApp(`/decks/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: 'Optionen für Weg' }));
    await user.click(screen.getByRole('button', { name: 'Karte löschen' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.getByTestId('note-list')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Karte löschen' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Löschen' }),
    );
    expect(await screen.findByText('In diesem Stapel gibt es noch keine Karten.')).toBeVisible();
    expect(await store.notes.listByDecks([deck.id])).toEqual([]);
  });

  it('lists sub-deck notes only when included', async () => {
    const user = userEvent.setup();
    const child = await store.decks.create({ parentId: deck.id, name: 'Herz' });
    await store.notes.create(
      {
        deckId: child.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Im Unterstapel', back: 'B', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await renderApp(`/decks/${deck.id}`);
    expect(await screen.findByText('Im Unterstapel')).toBeVisible();
    await user.click(screen.getByLabelText('Unterstapel einbeziehen'));
    expect(await screen.findByText('In diesem Stapel gibt es noch keine Karten.')).toBeVisible();
  });

  it('shows a placeholder for unknown card types and keeps the data', async () => {
    const note = await store.notes.create(
      {
        deckId: deck.id,
        type: 'future',
        typeVersion: 9,
        fields: { x: 1 },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: '' }],
    );
    await renderApp(`/decks/${deck.id}`);
    expect(await screen.findByText(/Unbekannter Kartentyp „future“/)).toBeVisible();
    expect((await store.notes.get(note.note.id))!.fields).toEqual({ x: 1 });
  });
});

async function basicNote(front: unknown, fields: Record<string, unknown> = {}) {
  return store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front, back: 'B', reverse: false, ...fields },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'fwd' }],
  );
}

async function positions() {
  const notes = await store.notes.listByDecks([deck.id]);
  const cards = await store.cards.listByNotes(notes.map((n) => n.id));
  return new Map(cards.map((c) => [c.id, c.position]));
}

describe('note order', () => {
  const titles = () =>
    within(screen.getByTestId('note-list'))
      .getAllByRole('listitem')
      .map((li) => within(li).getAllByRole('link')[0]!.textContent);

  it('reorders by keyboard and changes exactly one position', async () => {
    const user = userEvent.setup();
    for (const front of ['A', 'B', 'C']) await basicNote(front);
    const before = await positions();
    await renderApp(`/decks/${deck.id}`);
    await screen.findByTestId('note-list');
    expect(titles()).toEqual(['A', 'B', 'C']);

    await user.click(screen.getByRole('button', { name: 'Sortieren' }));
    const button = screen.getByRole('button', { name: 'C nach oben' });
    button.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(titles()).toEqual(['A', 'C', 'B']));

    const after = await positions();
    expect([...after].filter(([id, p]) => before.get(id) !== p)).toHaveLength(1);
  });

  it('shows the stored order on a fresh render', async () => {
    const a = await basicNote('A');
    const b = await basicNote('B');
    const [cardA] = await store.cards.listByNotes([a.note.id]);
    const [cardB] = await store.cards.listByNotes([b.note.id]);
    await store.cards.update(cardA!.id, { position: cardB!.position + 'V' });
    await renderApp(`/decks/${deck.id}`);
    await screen.findByTestId('note-list');
    expect(titles()).toEqual(['B', 'A']);
  });
});

describe('editor safety and types', () => {
  it('offers every built-in card type as a choice with its icon when creating', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    const group = await screen.findByRole('radiogroup', { name: 'Kartentyp' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(builtinCardTypes().length);
    expect(radios[0]).toBeChecked();
    for (const radio of radios) {
      await user.click(radio);
      expect(radio).toBeChecked();
      expect(radio.querySelector('svg')).not.toBeNull();
    }
  });

  it('shows the number of generated cards', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    expect(await screen.findByTestId('card-count')).toHaveTextContent('Erzeugt 1 Karte');
    await user.click(screen.getByLabelText(/Umkehrkarte/));
    expect(screen.getByTestId('card-count')).toHaveTextContent('Erzeugt 2 Karten');
  });

  it('confirms before dropping a card with learning state and restores it later', async () => {
    const user = userEvent.setup();
    const created = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Vorn', back: 'B', reverse: true },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [
        { ordinal: 1, key: 'fwd' },
        { ordinal: 2, key: 'rev' },
      ],
    );
    const rev = created.cards.find((c) => c.ordinal === 2)!;
    await store.reviews.record(
      {
        id: newId(),
        cardId: rev.id,
        at: new Date().toISOString(),
        rating: 3,
        durationMs: 1000,
        mode: 'scheduled',
        countedForFsrs: true,
        kind: 'review',
        fsrsBefore: rev.schedule,
        fsrsAfter: rev.schedule,
        scheduler: {
          model: 'FSRS-6',
          adapter: 1,
          desiredRetention: 0.9,
          learningSteps: [],
          relearningSteps: [],
          maximumInterval: 36500,
          enableFuzz: false,
          weightsId: null,
        },
        deviceId: newId(),
      },
      rev.schedule,
      rev.schedule,
    );

    await renderApp(`/notes/${created.note.id}`);
    await user.click(await screen.findByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('1 Karte mit Lernstand');
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await store.cards.listByNotes([created.note.id])).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Trotzdem speichern',
      }),
    );
    await screen.findByTestId('note-list');
    expect((await store.cards.listByNotes([created.note.id])).map((c) => c.id)).toEqual([
      created.cards.find((c) => c.ordinal === 1)!.id,
    ]);

    await openEditor(user, 'Vorn');
    await user.click(await screen.findByLabelText(/Umkehrkarte/));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByTestId('note-list');
    await waitFor(async () =>
      expect((await store.cards.listByNotes([created.note.id])).map((c) => c.id)).toContain(rev.id),
    );
    expect(await store.reviews.listByCard(rev.id)).toHaveLength(1);
  });

  it('shows notes of a newer type version read-only', async () => {
    const { note } = await basicNote('Neu angelegt');
    await store.notes.update(note.id, { typeVersion: 2 }, [{ ordinal: 1, key: 'fwd' }]);
    await renderApp(`/notes/${note.id}`);
    expect(await screen.findByText(/neueren App-Version/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    expect(screen.queryByLabelText('Vorderseite')).toBeNull();
  });

  it('blocks saving when stored fields cannot be read and leaves them untouched', async () => {
    const { note } = await basicNote(42);
    await renderApp(`/notes/${note.id}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Speichern gesperrt');
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    expect((await store.notes.get(note.id))!.fields).toMatchObject({ front: 42 });
  });
});
