import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { Deck, KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from './testUtils';

let restore: () => void;
let store: KarteiStore;
let deck: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  // Counted ratings would bring new cards back through their learning steps; this keeps one pass.
  await store.decks.update(deck.id, {
    overrides: { selection: 'all', failedHandling: 'none', offScheduleRunsAffectFsrs: false },
  });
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

async function answer(user: ReturnType<typeof userEvent.setup>, question: string, key: '1' | '2') {
  await screen.findByText(question);
  await user.keyboard(' ');
  await screen.findByTestId('study-back');
  await user.keyboard(key);
}

describe('session streak and end', () => {
  it('shows the streak from three on, takes it back with undo and offers the next step', async () => {
    for (const n of [1, 2, 3, 4]) await addBasicNote(store, deck, `Frage ${n}`, `Antwort ${n}`);
    const router = await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await answer(user, 'Frage 1', '2');
    await answer(user, 'Frage 2', '2');
    await screen.findByText('Frage 3');
    expect(screen.queryByTestId('study-streak')).not.toBeInTheDocument();
    await answer(user, 'Frage 3', '2');
    expect(await screen.findByTestId('study-streak')).toHaveTextContent('3 in Folge gewusst');

    // The rating has to be saved before it can be taken back.
    await screen.findByText('Frage 4');
    await user.keyboard('z');
    await screen.findByText('Frage 3');
    await waitFor(() => expect(screen.queryByTestId('study-streak')).not.toBeInTheDocument());
    if (!screen.queryByTestId('study-back')) await user.keyboard(' ');
    await screen.findByTestId('study-back');
    await user.keyboard('2');
    await answer(user, 'Frage 4', '1');

    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
    expect(screen.getByTestId('best-streak')).toHaveTextContent('3 in Folge');
    expect(screen.getByTestId('confetti')).toBeInTheDocument();
    // Four known answers were given, the one taken back does not count: 3 of 25 bananas.
    expect(await screen.findByTestId('session-reward')).toHaveTextContent('Noch 22 Bananen');
    await user.click(screen.getByRole('link', { name: 'Fehler noch einmal üben' }));
    expect(await screen.findByText('Frage 4')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ selection: 'mistakes' });
  });

  it('says how the next card comes in: after a known, a missed and a taken back one', async () => {
    for (const n of [1, 2, 3]) await addBasicNote(store, deck, `Frage ${n}`, `Antwort ${n}`);
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await screen.findByText('Frage 1');
    expect(screen.queryByTestId('card-exit')).not.toBeInTheDocument();
    await answer(user, 'Frage 1', '2');
    await screen.findByText('Frage 2');
    expect(screen.getByTestId('card-exit')).toHaveAttribute('data-kind', 'known');
    await answer(user, 'Frage 2', '1');
    await screen.findByText('Frage 3');
    expect(screen.getByTestId('card-exit')).toHaveAttribute('data-kind', 'missed');
    await user.keyboard('z');
    await screen.findByText('Frage 2');
    expect(screen.queryByTestId('card-exit')).not.toBeInTheDocument();
  });

  it('does not celebrate an empty session but offers to practise the whole deck', async () => {
    await store.decks.update(deck.id, { overrides: { newPerDay: 0 } });
    await addBasicNote(store, deck, 'Frage 1', 'Antwort 1');
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByText('Alles erledigt')).toBeInTheDocument();
    expect(screen.queryByTestId('confetti')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zu den Stapeln' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Ganzen Stapel üben' }));
    expect(await screen.findByText('Frage 1')).toBeInTheDocument();
  });
});
