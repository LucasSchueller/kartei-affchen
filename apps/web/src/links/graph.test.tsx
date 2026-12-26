import { render, screen, within } from '@testing-library/react';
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
import { addBasicNote } from '../study/testUtils';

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
}

async function chain() {
  const ids: string[] = [];
  for (const front of ['Sepsis', 'Schock', 'Niere', 'Dialyse']) {
    ids.push((await addBasicNote(store, deck, front, 'x')).note.id);
  }
  for (let i = 1; i < ids.length; i += 1) {
    await store.links.create({
      fromNoteId: ids[i - 1]!,
      to: { noteId: ids[i]! },
      kind: 'causeOf',
    });
  }
  await store.links.create({ fromNoteId: ids[0]!, to: { tag: 'Notfall' }, kind: 'seeAlso' });
  return ids;
}

describe('network view', () => {
  it('draws the links, lists them and opens a note preview', async () => {
    await chain();
    await renderApp('/verknuepfungen');
    const picture = await screen.findByTestId('link-graph');
    expect(picture.querySelectorAll('[data-node="note"]')).toHaveLength(4);
    expect(picture.querySelectorAll('[data-node="tag"]')).toHaveLength(1);
    const list = screen.getByRole('list', { name: 'Verknüpfungen als Liste' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(within(list).getByText('Tag „Notfall“')).toBeVisible();

    const node = within(picture).getByRole('button', { name: 'Vorschau: Sepsis' });
    node.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(await screen.findByTestId('note-preview')).toBeVisible();
  });

  it('shows only the neighbourhood up to depth two for one note', async () => {
    const ids = await chain();
    await renderApp(`/verknuepfungen?notiz=${ids[0]!}`);
    const picture = await screen.findByTestId('link-graph');
    expect(picture.querySelectorAll('[data-node="note"]')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Vorschau: Dialyse' })).toBeNull();
  });

  it('says so when there is nothing to show', async () => {
    await renderApp('/verknuepfungen');
    expect(await screen.findByText(/noch keine Verknüpfungen/)).toBeVisible();
  });
});
