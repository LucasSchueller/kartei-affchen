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
    expect(within(nav).getByRole('link', { name: 'Einstellungen' })).not.toHaveAttribute(
      'aria-current',
    );

    await user.click(within(nav).getByRole('link', { name: 'Einstellungen' }));
    await waitFor(() =>
      expect(within(nav).getByRole('link', { name: 'Einstellungen' })).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
    expect(within(nav).getByRole('link', { name: 'Stapel' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: /Lernvorlagen/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Fehlerbericht/ })).toBeInTheDocument();
  });

  it('marks the settings on pages that are reached from there', async () => {
    await renderApp('/daten');
    const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' });
    expect(within(nav).getByRole('link', { name: 'Einstellungen' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Stapel' })).not.toHaveAttribute('aria-current');
  });

  it('is hidden in the study view (focus mode)', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Fokus' });
    await renderApp(`/study/${deck.id}`);
    await screen.findByRole('heading', { level: 2, name: /Fokus/ });
    expect(screen.queryByRole('navigation', { name: 'Hauptnavigation' })).not.toBeInTheDocument();
  });
});

describe('theme setting', () => {
  it('shows all three choices and keeps the chosen one', async () => {
    const user = userEvent.setup();
    await renderApp('/einstellungen/aussehen');
    expect(await screen.findByRole('radio', { name: 'Automatisch' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Dunkel' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(window.localStorage.getItem('kartei.theme')).toBe('dark');
    await user.click(screen.getByRole('radio', { name: 'Automatisch' }));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });
});

describe('animation setting', () => {
  it('switches the animations off for the page and keeps the choice', async () => {
    const user = userEvent.setup();
    await renderApp('/einstellungen/aussehen');
    const box = await screen.findByRole('checkbox', { name: /^Animationen/ });
    expect(box).toBeChecked();
    await user.click(box);
    expect(document.documentElement).toHaveAttribute('data-motion', 'off');
    expect(window.localStorage.getItem('kartei.motion')).toBe('off');
    await user.click(box);
    expect(document.documentElement).not.toHaveAttribute('data-motion');
  });
});

describe('monkey setting', () => {
  it('hides the monkey everywhere and keeps the choice locally', async () => {
    const user = userEvent.setup();
    await renderApp('/einstellungen/aussehen');
    const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' });
    await user.click(screen.getByRole('checkbox', { name: /^Äffchen anzeigen/ }));
    expect(window.localStorage.getItem('kartei.mascot')).toBe('off');

    await user.click(within(nav).getByRole('link', { name: 'Stapel' }));
    expect(await screen.findByTestId('greeting')).toHaveTextContent('Hallo!');
    expect(screen.queryByRole('img', { name: /Äffchen/ })).not.toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Einstellungen' }));
    await user.click(await screen.findByRole('link', { name: /^Aussehen/ }));
    await user.click(await screen.findByRole('checkbox', { name: /^Äffchen anzeigen/ }));
    expect(window.localStorage.getItem('kartei.mascot')).toBe('on');
    await user.click(within(nav).getByRole('link', { name: 'Stapel' }));
    expect((await screen.findAllByRole('img', { name: /Äffchen/ })).length).toBeGreaterThan(0);
  });
});
