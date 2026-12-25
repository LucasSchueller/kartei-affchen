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
  await store.decks.update(deck.id, {
    overrides: { selection: 'all', order: 'fixed', resumeInterrupted: false },
  });
  const a = await addBasicNote(store, deck, 'Frage A', 'Antwort A');
  const b = await addBasicNote(store, deck, 'Frage B', 'Antwort B');
  return { deck, a: a.cards[0]!, b: b.cards[0]! };
}

const suspended = async (id: string) => (await store.cards.get(id))!.suspended;

describe('card menu while studying', () => {
  it('suspends through the menu and takes it back with undo', async () => {
    const user = userEvent.setup();
    const { deck, a } = await setup();
    await renderAt(`/study/${deck.id}`);
    await screen.findByText('Frage A');
    await user.click(screen.getByRole('button', { name: 'Karte' }));
    expect(screen.getByRole('link', { name: 'Karte bearbeiten' })).toHaveAttribute(
      'href',
      `/notes/${a.noteId}`,
    );
    await user.click(screen.getByRole('button', { name: 'Aussetzen' }));
    await screen.findByText('Frage B');
    expect(await suspended(a.id)).toBe(true);
    await user.keyboard('z');
    await screen.findByText('Die Karte ist wieder dabei.');
    await screen.findByText('Frage A');
    expect(await suspended(a.id)).toBe(false);
  });

  it('uses the keys s and b', async () => {
    const user = userEvent.setup();
    const { deck, a, b } = await setup();
    await renderAt(`/study/${deck.id}`);
    await screen.findByText('Frage A');
    await user.keyboard('s');
    await screen.findByText('Frage B');
    await user.keyboard('b');
    await screen.findByText('Gerade ist nichts fällig.');
    expect(await suspended(a.id)).toBe(true);
    await waitFor(async () => expect((await store.cards.get(b.id))!.buriedUntil).toBeDefined());
  });

  it('hints at a card that keeps failing only after revealing', async () => {
    const user = userEvent.setup();
    const { deck, a } = await setup();
    await store.cards.setSchedule(a.id, { ...a.schedule, lapses: 8 });
    await renderAt(`/study/${deck.id}`);
    await screen.findByText('Frage A');
    expect(screen.queryByText(/Diese Karte scheitert oft/)).toBeNull();
    await user.keyboard(' ');
    expect(await screen.findByText(/Diese Karte scheitert oft/)).toBeVisible();
  });
});
