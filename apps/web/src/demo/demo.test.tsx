import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { generateCardsChecked, parseFields } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { cardTypeRegistry } from '../card-types/registry';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { examplesFor, resolveDemoMedia } from './examples';

let restore: () => void;
let store: KarteiStore;
let idb: IDBFactory;

beforeEach(async () => {
  idb = new IDBFactory();
  restore = useIndexedDbGlobals(idb, IDBKeyRange);
  store = await openDexieStore();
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
  return { router, user: userEvent.setup() };
}

/** Rows of every table of the local database. */
async function rowCounts(): Promise<Record<string, number>> {
  const wait = <T,>(req: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('read failed'));
    });
  const db = await wait(idb.open('kartei-affchen'));
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names);
  const counts = await Promise.all(names.map((name) => wait(tx.objectStore(name).count())));
  db.close();
  return Object.fromEntries(names.map((name, i) => [name, counts[i] ?? 0]));
}

// A new card type without texts or an example fails here.
describe.each(cardTypeRegistry.list().map((def) => [def.id, def] as const))('%s', (id, def) => {
  it('is explained and has examples the editor would accept', async () => {
    const i18n = await initI18n();
    for (const key of ['short', 'what', 'goodFor', 'tip']) {
      expect(i18n.exists(`demo.types.${id}.${key}`), key).toBe(true);
    }
    const examples = examplesFor(id);
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      if (examples.length > 1) expect(example.label).toBeTruthy();
      const fields = parseFields(def, example.fields, def.version);
      expect(def.validate(fields)).toEqual([]);
      expect(generateCardsChecked(def, fields).length).toBeGreaterThan(0);
      for (const media of def.mediaIds?.(fields) ?? [])
        expect(resolveDemoMedia(media)).toBeTruthy();
    }
  });

  it('can be tried out and started again', async () => {
    const { user } = await renderAt(`/einstellungen/kartentypen/${id}`);
    const card = within(await screen.findByTestId('demo-card'));
    await user.click(card.getByRole('button', { name: /^(Aufdecken|Prüfen|Alle aufdecken)$/ }));
    expect(card.getByTestId('demo-after')).toHaveTextContent('Beim Lernen');
    await user.click(card.getByRole('button', { name: 'Nochmal ausprobieren' }));
    expect(card.getByTestId('demo-after')).toBeEmptyDOMElement();
  });
});

describe('card type demo', () => {
  it('is reached from the settings and lists every type', async () => {
    const { user } = await renderAt('/einstellungen');
    await user.click(await screen.findByRole('link', { name: /Kartentypen mit Beispielen/ }));
    await screen.findByRole('heading', { name: 'Kartentypen mit Beispielen' });
    const links = within(screen.getByRole('main')).getAllByRole('link');
    const types = links.filter((l) => /\/kartentypen\/./.test(l.getAttribute('href') ?? ''));
    expect(types).toHaveLength(cardTypeRegistry.list().length);
  });

  it('goes through all cards of a note and stores nothing', async () => {
    const { user } = await renderAt('/einstellungen/kartentypen/basic');
    const before = await rowCounts();
    await user.click(await screen.findByRole('radio', { name: 'Mit Umkehrkarte' }));
    expect(screen.getByText(/Karte 1 von 2/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(screen.getByRole('button', { name: 'Nächste Karte' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Nächste Karte' }));
    expect(screen.getByRole('group', { name: 'Beispiel zum Ausprobieren' })).toHaveFocus();
    expect(screen.getByText(/Karte 2 von 2/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(screen.queryByRole('button', { name: 'Nächste Karte' })).toBeNull();
    expect(await rowCounts()).toEqual(before);
    expect(before).toMatchObject({ decks: 0, notes: 0, cards: 0, reviewLogs: 0 });
  });

  it('opens the editor with the type of the example', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Erdkunde' });
    const { router, user } = await renderAt('/einstellungen/kartentypen/match');
    await user.click(await screen.findByRole('link', { name: 'Karte anlegen' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/decks/${deck.id}/notes/new`));
    expect(await screen.findByRole('button', { name: /^Kartentyp/ })).toHaveTextContent('Zuordnen');
  });
});
