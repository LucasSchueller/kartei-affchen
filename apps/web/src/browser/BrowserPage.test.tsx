import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import {
  MARKED_FLAG,
  newId,
  REVIEW_NEEDED_FLAG,
  type Card,
  type Deck,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import {
  applyReview,
  initialSchedule,
  recomputeSchedule,
  snapshotFromSettings,
} from '@kartei/scheduler';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';

let restore: () => void;
let store: KarteiStore;
let deck: Deck;
let other: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
  other = await store.decks.create({ parentId: null, name: 'Archiv' });
});

afterEach(() => {
  vi.restoreAllMocks();
  store.close();
  restore();
});

/** A note with a reversed card, so note actions and card actions differ. */
async function addNote(front: string, over: { type?: string; typeVersion?: number } = {}) {
  return store.notes.create(
    {
      deckId: deck.id,
      type: over.type ?? 'basic',
      typeVersion: over.typeVersion ?? 1,
      fields: { front, back: `Antwort ${front}`, reverse: true },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    [
      { ordinal: 1, key: 'fwd' },
      { ordinal: 2, key: 'rev' },
    ],
  );
}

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
  await screen.findByTestId('browser-count');
  return { router, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

/** The check boxes only show up on request. */
const startPicking = async (user: User) => {
  await user.click(screen.getByRole('button', { name: 'Auswählen' }));
  expect(screen.getByRole('button', { name: 'Fertig' })).toHaveFocus();
};

const selectAll = async (user: User) => {
  if (!screen.queryByRole('button', { name: 'Fertig' })) await startPicking(user);
  await user.click(screen.getByRole('button', { name: /Treffer auswählen/ }));
};

const click = async (user: User, name: string) => user.click(screen.getByRole('button', { name }));

const cardsOf = (noteId: string): Promise<Card[]> => store.cards.listByNotes([noteId]);

async function rate(card: Card): Promise<void> {
  const at = '2026-12-01T10:00:00.000Z';
  const snapshot = snapshotFromSettings({ desiredRetention: 0.9 } as never);
  const after = await applyReview({
    cardId: card.id,
    before: card.schedule,
    grade: 4,
    at,
    snapshot,
  });
  const log: ReviewLog = {
    id: newId(),
    cardId: card.id,
    at,
    rating: 4,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: card.schedule,
    fsrsAfter: after,
    scheduler: snapshot,
    deviceId: await store.settings.getDeviceId(),
  };
  await store.reviews.record(log, after, card.schedule);
}

describe('search in the app header', () => {
  it('starts with the cards of the open deck and can be widened to all', async () => {
    await addNote('Herz');
    const other = await store.decks.create({ parentId: null, name: 'Andere' });
    const { router, user } = await renderApp('/karten');
    expect(screen.queryByRole('link', { name: 'Karten suchen' })).toBeNull();

    await act(() => router.navigate({ to: '/decks/$deckId', params: { deckId: other.id } }));
    await user.click(await screen.findByRole('link', { name: 'In diesem Stapel suchen' }));
    expect(await screen.findByTestId('browser-scope')).toHaveTextContent('Nur in „Andere“');
    await waitFor(() => expect(screen.getByLabelText('Suchen')).toHaveFocus());
    expect(screen.getByTestId('browser-count')).toHaveTextContent('0 Karten');
    await user.click(screen.getByRole('button', { name: 'Überall suchen' }));
    await waitFor(() => expect(screen.getByTestId('browser-count')).toHaveTextContent('2 Karten'));
    expect(screen.getByLabelText('Suchen')).toHaveFocus();
    expect(screen.queryByTestId('browser-scope')).toBeNull();

    // Everywhere else it searches all cards at once, by key too.
    await act(() => router.navigate({ to: '/einstellungen' }));
    expect(await screen.findByRole('link', { name: 'Karten suchen' })).toBeVisible();
    await user.click(document.body);
    await user.keyboard('/');
    await waitFor(() => expect(router.state.location.href).toBe('/karten'));
    await waitFor(() => expect(screen.getByLabelText('Suchen')).toHaveFocus());
  });
});

describe('card browser', () => {
  it('searches from the URL, follows typing and reports broken tokens', async () => {
    await addNote('Herz');
    await addNote('Lunge');
    const { router, user } = await renderApp('/karten?q=lunge');
    expect(screen.getByTestId('browser-count')).toHaveTextContent('2 Karten');
    const field = screen.getByLabelText('Suchen');
    expect(field).toHaveValue('lunge');
    await user.clear(field);
    await user.type(field, 'herz ist:xy');
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'herz ist:xy' }));
    expect(screen.getByText(/„ist:xy“/)).toBeVisible();
    const rows = within(screen.getByTestId('browser-list')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Herz');
  });

  it('says why a picture was found: by the text of one of its fields', async () => {
    const box = { shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.1 };
    await store.notes.create(
      {
        deckId: deck.id,
        type: 'image-occlusion',
        typeVersion: 1,
        fields: {
          image: { mediaId: '0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2c', width: 10, height: 10 },
          mode: 'explore',
          header: '**Welke Blätter**\n\nTippe die Felder an.',
          masks: [
            { id: 'm1', ...box, answer: 'Erde trocken?' },
            { id: 'm2', ...box, answer: 'Umtopfen\nWurzeln prüfen' },
          ],
        },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'all' }],
    );
    const { user } = await renderApp('/karten?q=wurzeln');
    expect(screen.getByTestId('browser-count')).toHaveTextContent('1 Karte');
    expect(screen.getByRole('link', { name: 'Welke Blätter' })).toBeVisible();
    expect(screen.getByTestId('browser-found')).toHaveTextContent('Umtopfen Wurzeln prüfen');
    const field = screen.getByLabelText('Suchen');
    // the title already shows the word
    await user.clear(field);
    await user.type(field, 'welke');
    await waitFor(() => expect(screen.queryByTestId('browser-found')).not.toBeInTheDocument());
    // settings of the picture are no text
    await user.clear(field);
    await user.type(field, 'explore');
    await waitFor(() => expect(screen.getByTestId('browser-count')).toHaveTextContent('0 Karten'));
  });

  it('shows more on demand and selects all hits, also those not shown', async () => {
    for (let i = 0; i < 51; i++) await addNote(`Frage ${i}`);
    const { user } = await renderApp('/karten');
    const list = screen.getByTestId('browser-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(100);
    await selectAll(user);
    expect(screen.getByTestId('browser-count')).toHaveTextContent('102 ausgewählt');
    await click(user, 'Noch 2 Karten anzeigen');
    expect(within(list).getAllByRole('listitem')).toHaveLength(102);
  });

  it('acts on selected cards only: suspend, bury, flag', async () => {
    const { note } = await addNote('Herz');
    const { user } = await renderApp('/karten');
    expect(screen.queryByRole('checkbox')).toBeNull();
    await startPicking(user);
    await user.click(screen.getByRole('checkbox', { name: 'Herz (Karte 2) auswählen' }));
    for (const action of ['Aussetzen', 'Bis morgen zurückstellen', 'Auf „zu prüfen“ setzen']) {
      // buttons are locked while the previous action writes
      await waitFor(() => expect(screen.getByRole('button', { name: action })).toBeEnabled());
      await click(user, action);
    }
    await waitFor(async () => {
      const [first, second] = (await cardsOf(note.id)).sort((a, b) => a.ordinal - b.ordinal);
      expect(first).toMatchObject({ suspended: false });
      expect(first!.buriedUntil).toBeUndefined();
      expect(second).toMatchObject({ suspended: true, flags: [REVIEW_NEEDED_FLAG] });
      expect(Date.parse(second!.buriedUntil!)).toBeGreaterThan(Date.now());
    });
  });

  it('marks single cards and selections, filters by the mark and leaves the schedule alone', async () => {
    const { note } = await addNote('Herz');
    await rate((await cardsOf(note.id))[0]!);
    const before = new Map((await cardsOf(note.id)).map((c) => [c.id, c]));
    const { user } = await renderApp('/karten');
    await click(user, 'Herz (Karte 2) markieren');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Herz (Karte 2) markieren' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    await user.selectOptions(screen.getByLabelText('Status'), 'marked');
    await waitFor(() => expect(screen.getByTestId('browser-count')).toHaveTextContent(/^1 Karte$/));
    await user.selectOptions(screen.getByLabelText('Status'), '');
    await selectAll(user);
    await click(user, 'Markieren');
    await waitFor(async () => {
      for (const c of await cardsOf(note.id)) {
        expect(c.flags).toEqual([MARKED_FLAG]);
        expect(c.schedule).toEqual(before.get(c.id)!.schedule);
      }
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Markierung entfernen' })).toBeEnabled(),
    );
    await click(user, 'Markierung entfernen');
    await waitFor(async () =>
      expect((await cardsOf(note.id)).flatMap((c) => c.flags ?? [])).toEqual([]),
    );
  });

  it('tags and moves once per note, keeps every card and skips newer or unknown notes', async () => {
    const known = await addNote('Herz');
    const newer = await addNote('Neuer', { typeVersion: 99 });
    const unknown = await addNote('Fremd', { type: 'future' });
    const { user } = await renderApp('/karten');
    await selectAll(user);
    await user.type(screen.getByLabelText('Tags (mit Komma trennen)'), 'Kardio::ACS');
    await click(user, 'Tag hinzufügen');
    expect(await screen.findByText('1 Notiz geändert.')).toBeVisible();
    expect(screen.getByText(/2 Notizen wurden übersprungen/)).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Zielstapel'), other.id);
    await click(user, 'Verschieben');
    await waitFor(async () =>
      expect(await store.notes.get(known.note.id)).toMatchObject({
        deckId: other.id,
        tags: ['Kardio::ACS'],
      }),
    );
    for (const { note } of [known, newer, unknown]) expect(await cardsOf(note.id)).toHaveLength(2);
    for (const { note } of [newer, unknown]) {
      expect(await store.notes.get(note.id)).toEqual(note);
    }
  });

  it('resets only after confirmation, so that recomputing gives a new card again', async () => {
    const { note, cards } = await addNote('Herz');
    await rate(cards[0]!);
    const { user } = await renderApp('/karten');
    await selectAll(user);
    await click(user, 'Lernstand zurücksetzen');
    await click(user, 'Abbrechen');
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
    await click(user, 'Lernstand zurücksetzen');
    await click(user, 'Zurücksetzen');
    // the untouched reverse card needs no reset
    expect(await screen.findByText('1 Karte geändert.')).toBeVisible();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['reset', 'review']);
    const card = (await cardsOf(note.id)).find((c) => c.id === cards[0]!.id)!;
    expect(card.schedule).toEqual(initialSchedule());
    expect(await recomputeSchedule(card.id, logs)).toEqual(card.schedule);
  });

  it('deletes notes with all their cards after confirmation', async () => {
    const { note } = await addNote('Herz');
    const { user } = await renderApp('/karten');
    await startPicking(user);
    await user.click(screen.getByRole('checkbox', { name: 'Herz (Karte 1) auswählen' }));
    await click(user, 'Löschen');
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Dabei werden 2 Karten gelöscht.');
    await user.click(within(dialog).getByRole('button', { name: 'Endgültig löschen' }));
    expect(await screen.findByText('Keine Karte passt zur Suche.')).toBeVisible();
    expect(await store.notes.get(note.id)).toBeUndefined();
  });

  it('says how much was saved when an action fails half way', async () => {
    await addNote('Herz');
    const original = store.cards.update.bind(store.cards);
    let calls = 0;
    vi.spyOn(store.cards, 'update').mockImplementation((id, patch) =>
      ++calls > 1 ? Promise.reject(new Error('quota')) : original(id, patch),
    );
    const { user } = await renderApp('/karten');
    await selectAll(user);
    await click(user, 'Aussetzen');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Schon gespeichert: 1 von 2 Karten.',
    );
  });
});

it('opens the view on a click and keeps the search on the way back, also after editing', async () => {
  const { note, cards } = await addNote('Milz');
  await addNote('Leber');
  const { router, user } = await renderApp('/karten?q=Milz');
  await user.click(await screen.findByRole('link', { name: /^Milz.*2\)?$/ }));
  expect(await screen.findByTestId('card-view')).toHaveTextContent('Antwort Milz');
  await user.click(screen.getByRole('link', { name: 'Bearbeiten' }));
  await user.click(await screen.findByRole('button', { name: 'Speichern' }));
  await screen.findByTestId('card-view');
  await user.click(screen.getByRole('link', { name: 'Zurück zu allen Karten' }));
  expect(await screen.findByTestId('browser-count')).toHaveTextContent('2 Karten');
  expect(router.state.location.search).toEqual({ q: 'Milz' });
  expect(await cardsOf(note.id)).toEqual(expect.arrayContaining(cards));
});
