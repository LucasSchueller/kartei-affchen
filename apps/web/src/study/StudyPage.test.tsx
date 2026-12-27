import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { KarteiError } from '@kartei/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

/** Deck whose preset studies every card in fixed order (deterministic, independent of due dates). */
async function allCardsDeck(settings: Record<string, unknown> = {}) {
  const preset = await store.presets.create({
    name: 'Alle',
    settings: { selection: 'all', order: 'fixed', ratingScheme: 'four', ...settings },
  });
  const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, { presetId: preset.id });
  return deck;
}

/** Studies with the four-button scheme (the app default is two buttons). */
async function fourButtonDeck(name: string, color?: string) {
  const preset = await store.presets.create({ name: 'Vier', settings: { ratingScheme: 'four' } });
  const deck = await store.decks.create({
    parentId: null,
    name,
    ...(color ? { color } : {}),
  });
  await store.decks.update(deck.id, { presetId: preset.id });
  return deck;
}

describe('study page', () => {
  it('shows front, reveals the back and saves a rating via button', async () => {
    const deck = await fourButtonDeck('Anatomie', '#1d4ed8');
    const { cards } = await addBasicNote(store, deck, 'Hauptstadt?', '**Berlin**');
    await renderAt(`/study/${deck.id}`);

    const user = userEvent.setup();
    expect(await screen.findByText('Hauptstadt?')).toBeInTheDocument();
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(within(screen.getByTestId('study-back')).getByText('Berlin')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Gut.*Min\./ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Gut/ }));

    // ADR 0013: a new card in a learning step comes back, so a round starts with a break screen.
    expect(await screen.findByText('Runde 1: 1 Karte')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Für heute fertig' }));
    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
    expect(screen.getByText('1 Karte gelernt.')).toBeInTheDocument();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.rating).toBe(3);
  });

  it('supports keyboard shortcuts and swaps the faces of a reverse card', async () => {
    const deck = await fourButtonDeck('A');
    const { cards } = await addBasicNote(store, deck, 'Vorne', 'Hinten', true);
    const [fwd, rev] = [1, 2].map((o) => cards.find((c) => c.ordinal === o)!);
    await store.cards.update(fwd!.id, { suspended: true });
    await renderAt(`/study/${deck.id}`);

    const user = userEvent.setup();
    expect(await screen.findByText('Hinten')).toBeInTheDocument();
    await user.keyboard('1');
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    await user.keyboard(' ');
    expect(within(await screen.findByTestId('study-back')).getByText('Vorne')).toBeInTheDocument();
    await user.keyboard('4');
    await waitFor(async () => expect(await store.reviews.listByCard(rev!.id)).toHaveLength(1));
    expect((await store.reviews.listByCard(rev!.id))[0]!.rating).toBe(4);
  });

  it('rests the shortcuts while the overview of the keys is open', async () => {
    const deck = await fourButtonDeck('Tasten');
    await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await screen.findByText('Vorne');
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Tastenkürzel' });
    act(() => (document.activeElement as HTMLElement).blur());
    await user.keyboard(' ');
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(dialog).not.toBeInTheDocument();
    await user.keyboard(' ');
    expect(await screen.findByTestId('study-back')).toHaveTextContent('Hinten');
  });

  it('does not run on to the next card while a key is held', async () => {
    const deck = await fourButtonDeck('Halten');
    const { cards } = await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await screen.findByText('Vorne');
    await user.keyboard(' ');
    await screen.findByTestId('study-back');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', repeat: true }));
    });
    await user.keyboard('2');
    await waitFor(async () => {
      const logs = await store.reviews.listByCard(cards[0]!.id);
      expect(logs.map((log) => log.rating)).toEqual([2]);
    });
  });

  it('shows the due and new counts in the deck tree with a study link', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    await addBasicNote(store, deck, 'a', 'b');
    await addBasicNote(store, deck, 'c', 'd');
    await renderAt('/decks');
    expect(await screen.findByText('0 fällig · 2 neu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anatomie lernen' })).toHaveAttribute(
      'href',
      `/study/${deck.id}`,
    );
  });
});

describe('study page session controller', () => {
  it('offers two buttons by default (Nicht gewusst / Gewusst), without any preset', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Standard' });
    await addBasicNote(store, deck, 'Frage', 'Antwort');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Frage')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(await screen.findByRole('button', { name: /^Nicht gewusst/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Gewusst/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Gut/ })).not.toBeInTheDocument();
  });

  it('offers two buttons for the binary scheme and rates by key 1/2', async () => {
    const deck = await allCardsDeck({ ratingScheme: 'binary' });
    const { cards } = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(await screen.findByRole('button', { name: /^Nicht gewusst/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Gewusst/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Gut/ })).not.toBeInTheDocument();
    await user.keyboard('2');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.answer).toEqual({ scheme: 'binary', value: 2 });
    expect(logs[0]!.rating).toBe(3);
  });

  it('shows the waiting screen with a countdown for a learning step', async () => {
    const deck = await allCardsDeck({
      failedHandling: 'learningSteps',
      learningSteps: ['1m'],
    });
    await addBasicNote(store, deck, 'Lernschritt', 'Antwort');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('1');
    expect(await screen.findByText('Nächste Karte in 1 Min.')).toBeInTheDocument();
    expect(screen.getByTestId('study-countdown')).toHaveTextContent(/^Noch \d:\d\d$/);
    expect(screen.getByRole('button', { name: /^Rückgängig/ })).toBeEnabled();
  });

  it('waiting screen: "show anyway" shows the card, "done for today" ends the session', async () => {
    const make = async () => {
      const deck = await allCardsDeck({ failedHandling: 'learningSteps', learningSteps: ['30m'] });
      await addBasicNote(store, deck, 'Lernschritt', 'Antwort');
      return deck;
    };
    const user = userEvent.setup();
    const deck = await make();
    await renderAt(`/study/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('1');
    await user.click(await screen.findByRole('button', { name: 'Jetzt trotzdem wiederholen' }));
    expect(await screen.findByText('Lernschritt')).toBeInTheDocument();
    await user.keyboard(' 1');
    await user.click(await screen.findByRole('button', { name: 'Für heute beenden' }));
    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
  });

  it('offers "Für heute raus" after three failures of one card', async () => {
    const deck = await allCardsDeck({ failedHandling: 'afterNCards', failedAfterN: 1 });
    await addBasicNote(store, deck, 'Schwer', 'Antwort');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Schwer')).toBeInTheDocument();
    for (let i = 0; i < 2; i++) {
      await user.keyboard(' 1');
      await waitFor(() => expect(screen.queryByTestId('study-back')).not.toBeInTheDocument());
    }
    expect(screen.queryByRole('button', { name: 'Für heute raus' })).not.toBeInTheDocument();
    await user.keyboard(' 1');
    await user.click(await screen.findByRole('button', { name: 'Für heute raus' }));
    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
  });

  it('offers five buttons for the confidence scheme', async () => {
    const deck = await allCardsDeck({ ratingScheme: 'confidence5' });
    await addBasicNote(store, deck, 'Frage', 'Antwort');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    for (const name of ['Nochmal', 'Schwer', 'Unsicher', 'Gut', 'Leicht']) {
      expect(await screen.findByRole('button', { name: new RegExp(`^${name}`) })).toBeEnabled();
    }
  });

  it('undoes a rating with the button and with Z and announces it', async () => {
    const deck = await allCardsDeck();
    const { cards } = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Rückgängig/ }));
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
    expect(await screen.findByText('Die letzte Bewertung wurde zurückgenommen.')).toBeVisible();
    expect(screen.getByText('Die letzte Bewertung wurde zurückgenommen.')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.queryByTestId('study-back')).not.toBeInTheDocument();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['review', 'undo']);

    await user.keyboard(' 3');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    await user.keyboard('z');
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
  });

  it('undoes the last rating on the finished screen', async () => {
    const deck = await allCardsDeck();
    await addBasicNote(store, deck, 'Einzige Frage', 'Antwort');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Rückgängig/ }));
    expect(await screen.findByText('Einzige Frage')).toBeInTheDocument();
    expect(screen.queryByText('Geschafft!')).not.toBeInTheDocument();
  });

  it('offers to resume after remounting and continues at the next card', async () => {
    const deck = await allCardsDeck();
    for (const c of ['A', 'B', 'C']) await addBasicNote(store, deck, `Frage ${c}`, `Antwort ${c}`);
    const first = await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    first.unmount();

    await renderAt(`/study/${deck.id}`);
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Weitermachen bei Karte 2 von 3' }),
    );
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    expect(screen.queryByText('Frage A')).not.toBeInTheDocument();
  });

  it('starts anew from the resume dialog with the full order again', async () => {
    const deck = await allCardsDeck();
    for (const c of ['A', 'B']) await addBasicNote(store, deck, `Frage ${c}`, `Antwort ${c}`);
    const first = await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    first.unmount();
    await renderAt(`/study/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: 'Neu beginnen' }));
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
  });

  it('shows the failure round and open failures instead of "5 of 5"', async () => {
    const deck = await allCardsDeck();
    for (const c of ['A', 'B']) await addBasicNote(store, deck, `Frage ${c}`, `Antwort ${c}`);
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 2');
    await user.keyboard(' 1');
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    expect(screen.getByTestId('study-progress')).toHaveTextContent('Karte 2 von 2');
    await user.keyboard(' 3');
    // The break screen comes before every failure round (ADR 0013).
    expect(await screen.findByText('Runde 1: 1 Karte')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weiter' }));
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
    const progress = screen.getByTestId('study-progress');
    expect(progress).toHaveTextContent('Fehlerrunde 1');
    expect(progress).toHaveTextContent('1 Fehler offen');
    expect(progress).not.toHaveTextContent(' von ');
  });

  it('quick choice via ?selection= studies the whole deck instead of the due cards', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Schnell' });
    const { cards } = await addBasicNote(store, deck, 'Neue Frage', 'Antwort');
    const card = cards[0]!;
    await store.cards.setSchedule(card.id, {
      ...card.schedule,
      status: 'review',
      state: 2,
      reps: 3,
      stability: 10,
      difficulty: 5,
      lastReview: new Date(Date.now() - 86_400_000).toISOString(),
      due: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    });
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Gerade ist nichts fällig.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Auswahl' }));
    await user.click(screen.getByRole('link', { name: 'Ganzer Stapel' }));
    expect(await screen.findByText('Neue Frage')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Auswahl' }));
    expect(screen.getByRole('link', { name: 'Ganzer Stapel' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await user.click(screen.getByRole('link', { name: 'Nur Fehler' }));
    expect(await screen.findByText('Gerade ist nichts fällig.')).toBeInTheDocument();
  });

  it('keeps the rating on a save error, blocks the buttons and retries with the same log', async () => {
    const deck = await allCardsDeck();
    const { cards } = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    await addBasicNote(store, deck, 'Frage B', 'Antwort B');
    const record = store.reviews.record.bind(store.reviews);
    let failures = 1;
    store.reviews.record = (...args) => {
      if (failures-- > 0) return Promise.reject(new KarteiError('storage_quota', 'full'));
      return record(...args);
    };
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    expect(await screen.findByText('Der Speicher ist voll')).toBeInTheDocument();
    expect(screen.getByText('Frage A')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Gut/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Rückgängig/ })).toBeDisabled();
    // Keys do nothing while the save is pending.
    await user.keyboard('1');
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Frage B')).toBeInTheDocument();
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.rating).toBe(3);
  });

  it('Enter on a focused link follows the link instead of revealing the card', async () => {
    const deck = await allCardsDeck();
    await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Frage A')).toBeInTheDocument();
    screen.getByRole('link', { name: 'Zurück zu den Stapeln' }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('button', { name: 'Neuer Stapel' })).toBeInTheDocument();
  });

  it('asks before leaving with an unsaved rating', async () => {
    const deck = await allCardsDeck();
    await addBasicNote(store, deck, 'Frage A', 'Antwort A');
    store.reviews.record = () => Promise.reject(new KarteiError('storage_quota', 'full'));
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.keyboard('3');
    await screen.findByText('Der Speicher ist voll');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(screen.getByRole('link', { name: 'Zurück zu den Stapeln' }));
    expect(confirm).toHaveBeenCalledWith(
      'Die Bewertung ist noch nicht gespeichert. Seite trotzdem verlassen?',
    );
    expect(screen.getByText('Frage A')).toBeInTheDocument();
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('link', { name: 'Zurück zu den Stapeln' }));
    expect(await screen.findByRole('button', { name: 'Neuer Stapel' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('leaves the waiting screen by itself when the step is over (fake clock)', async () => {
    const deck = await allCardsDeck({ failedHandling: 'learningSteps', learningSteps: ['1m'] });
    await addBasicNote(store, deck, 'Lernschritt', 'Antwort');
    // Fake timers from the start (so the page's timers are fake), time still flows normally.
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    try {
      await renderAt(`/study/${deck.id}`);
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
      await user.keyboard('1');
      expect(await screen.findByTestId('study-countdown')).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(62_000);
      });
      expect(await screen.findByText('Lernschritt')).toBeInTheDocument();
      expect(screen.queryByTestId('study-countdown')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
