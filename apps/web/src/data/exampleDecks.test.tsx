import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { Deck, KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { createAuthApi } from '../account/api';
import { AccountContext, type AccountState } from '../account/context';
import { initI18n } from '../i18n';
import type { ImportClient } from '../import/client';
import { StoreProvider } from '../store/StoreProvider';
import { DataPage } from './DataPage';
import { dismissUpdate, exampleStatus, isDismissed, type Example } from './examples';

const SIGNED_IN: AccountState = {
  status: 'signedIn',
  user: { id: 'u1', email: 'a@example.org', name: 'A', isAdmin: false },
  checkedAt: '2030-01-01T00:00:00.000Z',
  offline: false,
};
const LIST = { examples: [{ file: 'Erste Hilfe.lernpaket', name: 'Erste Hilfe', size: 2 }] };

afterEach(() => vi.unstubAllGlobals());

async function renderPage(
  state: AccountState,
  download: () => Response,
  { list = LIST, store = createMemoryStore() }: { list?: object; store?: KarteiStore } = {},
) {
  const fetchFn = vi.fn((url: string) =>
    Promise.resolve(url === '/api/examples' ? Response.json(list) : download()),
  );
  vi.stubGlobal('fetch', fetchFn);
  const client = {
    // Like the worker client: rejects with AbortError when aborted.
    analyse: vi.fn<ImportClient['analyse']>(async (_file, cb) => {
      await Promise.resolve();
      cb?.signal?.throwIfAborted();
      return {
        format: 'lernpaket',
        counts: { notes: 5, cards: 6, logs: 0, media: 0, decks: 1 },
        hints: [],
        space: { neededBytes: 1, availableBytes: null },
      };
    }),
    run: vi.fn<ImportClient['run']>(),
  };
  const i18n = await initI18n();
  const value = {
    state,
    api: createAuthApi(),
    refresh: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
    adopt: () => undefined,
  };
  render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={store}>
          <AccountContext.Provider value={value}>
            <DataPage client={client} />
          </AccountContext.Provider>
        </StoreProvider>
      </I18nextProvider>
    </StrictMode>,
  );
  return { client, fetchFn };
}

it('opens the preview for an example and imports nothing by itself', async () => {
  const { client } = await renderPage(SIGNED_IN, () => new Response('PK'));
  await userEvent.click(await screen.findByRole('button', { name: '„Erste Hilfe“ importieren' }));

  expect(await screen.findByTestId('import-count-notes')).toHaveTextContent('5');
  expect(client.analyse.mock.lastCall?.[0].name).toBe('Erste Hilfe.lernpaket');
  expect(client.run).not.toHaveBeenCalled();

  // The normal import starts with the file choice again.
  await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
  await userEvent.click(screen.getByTestId('import-open'));
  expect(screen.getByTestId('import-file')).toBeInTheDocument();
});

it('says so when the example cannot be loaded', async () => {
  await renderPage(SIGNED_IN, () => new Response(null, { status: 500 }));
  await userEvent.click(await screen.findByTestId('example-open'));
  expect(await screen.findByRole('alert')).toHaveTextContent('konnte nicht geladen werden');
});

it('asks for examples only when signed in and online', async () => {
  const { fetchFn } = await renderPage({ ...SIGNED_IN, offline: true }, () => new Response('PK'));
  await waitFor(() => expect(screen.getByTestId('import-open')).toBeInTheDocument());
  expect(fetchFn).not.toHaveBeenCalled();
  expect(screen.queryByTestId('examples')).toBeNull();
});

/** The example deck as imported with this version; `null`: before the app remembered versions. */
async function withDeck(version: string | null) {
  const store = createMemoryStore();
  const deck = await store.decks.create({ parentId: null, name: 'Erste Hilfe' });
  const packages = { [deck.id]: { version, importedAt: '2030-01-01T00:00:00.000Z' } };
  if (version !== null) await store.importWriter.commit({ decks: [{ ...deck, packages } as Deck] });
  const example: Example = {
    ...LIST.examples[0]!,
    packageKey: deck.id,
    rootDeckIds: [deck.id],
    version: '1.1.0',
  };
  return { store, example };
}

it.each([
  ['1.0.0', '„Erste Hilfe“ aktualisieren', 'Neue Fassung verfügbar. Du hast 1.0.0, neu ist 1.1.0.'],
  ['1.1.0', '„Erste Hilfe“ importieren', 'Du hast die aktuelle Fassung (1.1.0).'],
  [null, '„Erste Hilfe“ importieren', 'Dieser Stapel ist schon bei dir.'],
])('says how the example relates to version %s that is here', async (version, button, text) => {
  const { store, example } = await withDeck(version);
  await renderPage(SIGNED_IN, () => new Response('PK'), { list: { examples: [example] }, store });
  expect(await screen.findByRole('button', { name: button })).toBeInTheDocument();
  expect(await screen.findByTestId('example-status')).toHaveTextContent(text);
});

it('hides the hint for one version only', async () => {
  const { store, example } = await withDeck('1.0.0');
  expect(exampleStatus(example, await store.decks.list())?.relation).toBe('newer');
  expect(isDismissed(example)).toBe(false);
  dismissUpdate(example);
  expect(isDismissed(example)).toBe(true);
  expect(isDismissed({ ...example, version: '1.2.0' })).toBe(false);
  window.localStorage.clear();
});
