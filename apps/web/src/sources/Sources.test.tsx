import { configure, render, screen, waitFor, within } from '@testing-library/react';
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

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;
let deck: Deck;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  const preset = await store.presets.create({
    name: 'Alle',
    settings: { selection: 'all', order: 'fixed' },
  });
  deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, { presetId: preset.id });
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

describe('source directory', () => {
  it('creates, edits and soft-deletes a source and rejects an invalid year', async () => {
    const user = userEvent.setup();
    await renderApp('/quellen');
    expect(await screen.findByText('Noch keine Quellen angelegt.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Neue Quelle' }));
    await user.type(screen.getByLabelText('Kürzel'), 'NS');
    await user.type(screen.getByLabelText('Titel'), 'Lehrbuch');
    await user.type(screen.getByLabelText('Jahr'), '24');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('vierstelliges Jahr');
    expect(await store.sources.list()).toHaveLength(0);

    await user.clear(screen.getByLabelText('Jahr'));
    await user.type(screen.getByLabelText('Jahr'), '2024');
    await user.type(screen.getByLabelText('Auflage'), '3. Auflage');
    await user.type(screen.getByLabelText('Seitenversatz'), '-2');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const list = await screen.findByRole('list', { name: 'Quellen' });
    expect(list).toHaveTextContent('NS');
    expect(list).toHaveTextContent('Lehrbuch, 3. Auflage · 2024');
    const [created] = await store.sources.list();
    expect(created).toMatchObject({ short: 'NS', year: 2024, pageOffset: -2 });

    await user.click(screen.getByRole('button', { name: 'Quelle NS bearbeiten' }));
    await user.clear(screen.getByLabelText('Auflage'));
    await user.clear(screen.getByLabelText('Titel'));
    await user.type(screen.getByLabelText('Titel'), 'Lehrbuch Rettung');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () =>
      expect((await store.sources.get(created!.id))?.title).toBe('Lehrbuch Rettung'),
    );
    const edited = await store.sources.get(created!.id);
    expect(edited?.edition).toBeUndefined();
    expect(edited?.year).toBe(2024);

    const { note } = await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await store.notes.update(note.id, { sources: [{ sourceId: created!.id, page: '5' }] }, [
      { ordinal: 1, key: 'fwd' },
    ]);
    await user.click(screen.getByRole('button', { name: 'Quelle NS löschen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('1 Karte verweist darauf');
    await user.click(within(dialog).getByRole('button', { name: 'Löschen' }));
    await waitFor(async () => expect(await store.sources.list()).toHaveLength(0));
    expect(await screen.findByText('Noch keine Quellen angelegt.')).toBeVisible();
  });
});

describe('evidence on notes', () => {
  it('adds an evidence to a note and the study view shows it after revealing', async () => {
    const user = userEvent.setup();
    await store.sources.create({ short: 'NS', title: 'Lehrbuch' });
    const { note } = await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await renderApp(`/notes/${note.id}`);
    await user.click(await screen.findByText('Mehr'));
    await user.type(screen.getByLabelText('Seite'), '529');
    await user.type(screen.getByLabelText('Abschnitt'), 'Atemwege');
    await user.click(screen.getByRole('button', { name: 'Beleg hinzufügen' }));
    expect(screen.getByRole('list', { name: 'Belege dieser Karte' })).toHaveTextContent(
      'NS · S. 529 · Atemwege',
    );
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () =>
      expect((await store.notes.get(note.id))?.sources).toEqual([
        { sourceId: (await store.sources.list())[0]!.id, page: '529', section: 'Atemwege' },
      ]),
    );
  });

  it('shows a removed source as "Quelle entfernt" when studying', async () => {
    const user = userEvent.setup();
    const source = await store.sources.create({ short: 'NS', title: 'Lehrbuch' });
    const { note } = await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await store.notes.update(note.id, { sources: [{ sourceId: source.id, page: '529' }] }, [
      { ordinal: 1, key: 'fwd' },
    ]);
    await renderApp(`/study/${deck.id}`);
    await screen.findByText('Vorne');
    await user.keyboard(' ');
    await waitFor(() =>
      expect(screen.getByTestId('study-evidence')).toHaveTextContent('NS S. 529'),
    );
    await store.sources.softDelete(source.id);
    await waitFor(() =>
      expect(screen.getByTestId('study-evidence')).toHaveTextContent('Quelle entfernt, S. 529'),
    );
  });

  it('turns [NS 529] into a citation and keeps an unknown short name literal', async () => {
    const user = userEvent.setup();
    await store.sources.create({ short: 'NS', title: 'Lehrbuch', edition: '3. Auflage' });
    await addBasicNote(store, deck, 'Frage', 'Siehe [NS 529] und [XY 1]');
    await renderApp(`/study/${deck.id}`);
    await screen.findByText('Frage');
    await user.keyboard(' ');
    const back = await screen.findByTestId('study-back');
    await waitFor(() => expect(back.querySelector('.beleg')).not.toBeNull());
    expect(back.querySelector('.beleg')).toHaveTextContent('NS 529');
    expect(back.querySelector('.beleg')).toHaveAttribute('title', 'Lehrbuch, 3. Auflage');
    expect(back).toHaveTextContent('[XY 1]');
    expect(back.querySelectorAll('.beleg')).toHaveLength(1);
  });
});
