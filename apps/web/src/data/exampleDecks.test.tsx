import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { createMemoryStore } from '@kartei/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { createAuthApi } from '../account/api';
import { AccountContext, type AccountState } from '../account/context';
import { initI18n } from '../i18n';
import type { ImportClient } from '../import/client';
import { StoreProvider } from '../store/StoreProvider';
import { DataPage } from './DataPage';

const SIGNED_IN: AccountState = {
  status: 'signedIn',
  user: { id: 'u1', email: 'a@example.org', name: 'A', isAdmin: false },
  checkedAt: '2030-01-01T00:00:00.000Z',
  offline: false,
};
const LIST = { examples: [{ file: 'Erste Hilfe.lernpaket', name: 'Erste Hilfe', size: 2 }] };

afterEach(() => vi.unstubAllGlobals());

async function renderPage(state: AccountState, download: () => Response) {
  const fetchFn = vi.fn((url: string) =>
    Promise.resolve(url === '/api/examples' ? Response.json(LIST) : download()),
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
        <StoreProvider store={createMemoryStore()}>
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
