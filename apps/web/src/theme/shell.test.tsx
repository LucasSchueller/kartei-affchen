import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  window.localStorage.clear();
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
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

describe('tab bar', () => {
  it('is a labelled navigation and marks the current area', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' });
    const decks = within(nav).getByRole('link', { name: 'Stapel' });
    await waitFor(() => expect(decks).toHaveAttribute('aria-current', 'page'));
    expect(within(nav).getByRole('link', { name: 'Presets' })).not.toHaveAttribute('aria-current');

    await user.click(within(nav).getByRole('link', { name: 'Presets' }));
    await waitFor(() =>
      expect(within(nav).getByRole('link', { name: 'Presets' })).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
    expect(within(nav).getByRole('link', { name: 'Stapel' })).not.toHaveAttribute('aria-current');
  });
});

describe('monkey setting', () => {
  it('hides the monkey on the empty deck page and keeps the choice locally', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    expect(await screen.findByRole('img', { name: /Äffchen/ })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Äffchen anzeigen' }));
    expect(screen.queryByRole('img', { name: /Äffchen/ })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('kartei.mascot')).toBe('off');

    await user.click(screen.getByRole('checkbox', { name: 'Äffchen anzeigen' }));
    expect(await screen.findByRole('img', { name: /Äffchen/ })).toBeInTheDocument();
    expect(window.localStorage.getItem('kartei.mascot')).toBe('on');
  });
});
