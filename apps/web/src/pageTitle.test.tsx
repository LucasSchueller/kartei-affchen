import { act, cleanup, configure, render, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccountProvider } from './account/AccountProvider';
import type { FetchLike } from './account/api';
import { App } from './App';
import { initI18n } from './i18n';
import { AppRouter, createAppRouter } from './router';
import { StoreProvider } from './store/StoreProvider';
import { addBasicNote } from './study/testUtils';

configure({ asyncUtilTimeout: 5000 });

const APP = 'Kartei-Äffchen';
const admin = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: true };

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  localStorage.clear();
  document.title = APP;
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  cleanup();
  store.close();
  restore();
});

async function renderAt(path: string, user: typeof admin | null = null) {
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
  const fetchFn: FetchLike = (url) => {
    if (url === '/gesund') return json({ status: 'ok', accounts: true });
    if (url === '/api/auth/me')
      return json({ user, server: { registrationMode: 'invite', mail: true } });
    return Promise.reject(new TypeError('network down'));
  };
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AccountProvider fetchFn={fetchFn}>
            <AppRouter router={router} />
          </AccountProvider>
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return router;
}

const titled = (page: string) =>
  waitFor(() => expect(document.title).toBe(page === '' ? APP : `${page} | ${APP}`));

const SIGNED_IN = ['/konto', '/admin'];
/** Expected title of every route; a new route has to be added here (see the first test). */
const TITLES: Record<string, string> = {
  '/': 'Stapel',
  '/decks': 'Stapel',
  '/decks/$deckId': 'Anatomie',
  '/decks/$deckId/ansehen': 'Karten ansehen: Anatomie',
  '/decks/$deckId/notes/new': 'Neue Karte',
  '/notes/$noteId': 'Karte bearbeiten',
  '/study/$deckId': 'Lernen: Anatomie',
  '/zu-zweit/$deckId': 'Zu zweit: Anatomie',
  '/karten': 'Kartenbrowser',
  '/verknuepfungen': 'Kartennetz',
  '/glossar': 'Glossar',
  '/glossar/$glossaryId': 'Fachwörter',
  '/quellen': 'Quellen',
  '/planung': 'Planung',
  '/pruefungen': 'Prüfungen',
  '/probeklausur': 'Probeklausur',
  '/statistik': 'Statistik',
  '/sammlung': 'Deine Sammlung',
  '/einstellungen': 'Einstellungen',
  '/einstellungen/aussehen': 'Aussehen',
  '/einstellungen/lerntag': 'Lerntag und Lernzeit',
  '/einstellungen/erinnerung': 'Lernerinnerung',
  '/einstellungen/sicherung': 'Sicherung',
  '/einstellungen/verknuepfungsarten': 'Verknüpfungsarten',
  '/einstellungen/claude': 'Claude',
  '/verbinden': 'Mit Claude verbinden',
  '/vorschlaege': 'Vorschläge von Claude',
  '/vorschlaege/$proposalId': 'Vorschläge von Claude',
  '/einstellungen/kartentypen': 'Kartentypen mit Beispielen',
  '/einstellungen/kartentypen/$typeId': 'Lückentext',
  '/presets': 'Lernvorlagen',
  '/presets/$presetId': 'Intensiv',
  '/daten': 'Import und Export',
  '/konto': 'Konto',
  '/admin': 'Verwaltung',
  '/anmelden': 'Anmelden',
  '/app-anmeldung': 'In der App anmelden',
  '/einladung': 'Einladung annehmen',
  '/passwort-vergessen': 'Passwort vergessen',
  '/passwort-neu': 'Neues Passwort festlegen',
  '/impressum': 'Impressum',
  '/datenschutz': 'Datenschutzerklärung',
  '/fehlerbericht': 'Fehlerbericht',
};

describe('page title', () => {
  it('is defined for every route', () => {
    expect(Object.keys(TITLES).sort()).toEqual(Object.keys(createAppRouter().routesByPath).sort());
  });

  it.each(Object.entries(TITLES))('%s shows "%s"', async (route, title) => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    const { note } = await addBasicNote(store, deck, 'Frage', 'Antwort');
    const glossary = await store.glossaries.create({ name: 'Fachwörter' });
    const preset = await store.presets.create({ name: 'Intensiv', settings: {} });
    const path = route
      .replace('$deckId', deck.id)
      .replace('$noteId', note.id)
      .replace('$glossaryId', glossary.id)
      .replace('$presetId', preset.id)
      .replace('$typeId', 'cloze');
    await renderAt(path, SIGNED_IN.includes(route) ? admin : null);
    await titled(title);
  });

  it('follows navigation and renaming and never keeps the title of the last page', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    const router = await renderAt(`/decks/${deck.id}`);
    await titled('Anatomie');
    await act(() => store.decks.update(deck.id, { name: 'Physiologie' }));
    await titled('Physiologie');
    await act(() => router.navigate({ to: '/decks/$deckId', params: { deckId: 'weg' } }));
    await titled('');
    await act(() => router.navigate({ to: '/statistik' }));
    await titled('Statistik');
    act(() => router.history.push('/gibt-es-nicht'));
    await titled('Seite nicht gefunden');
  });
});
