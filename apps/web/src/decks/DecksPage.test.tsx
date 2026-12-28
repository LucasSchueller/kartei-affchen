import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { KarteiError, type KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { ring } from '../errors/logger';
import { StoreProvider } from '../store/StoreProvider';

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

async function renderApp(path = '/') {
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
  return { router };
}

async function createDeck(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: 'Neuer Stapel' }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByLabelText('Name'), name);
  await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
  await screen.findByRole('link', { name });
}

async function editMode(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Bearbeiten' }));
}

/** Opens the options of a deck (edit mode) and returns the group with its actions. */
async function options(user: ReturnType<typeof userEvent.setup>, name: string) {
  const toggle = screen.getByRole('button', { name: `Optionen für ${name}` });
  if (toggle.getAttribute('aria-expanded') !== 'true') await user.click(toggle);
  return within(screen.getByRole('group', { name: `${name} bearbeiten` }));
}

const rows = () => within(screen.getByTestId('deck-tree')).getAllByRole('listitem');
const names = () => rows().map((r) => within(r).getAllByRole('link')[0]!.textContent);

describe('decks page', () => {
  it('redirects / to /decks and shows the empty state', async () => {
    const { router } = await renderApp('/');
    expect(await screen.findByText('Noch keine Stapel. Lege den ersten an.')).toBeInTheDocument();
    expect(screen.getByText('Karteikarten lernen, auch ohne Netz.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/decks');
  });

  it('creates decks and a sub-deck', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'Anatomie');
    await createDeck(user, 'Pharmakologie');

    await editMode(user);
    await user.click(
      (await options(user, 'Anatomie')).getByRole('button', { name: 'Unterstapel anlegen' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Neuer Unterstapel' });
    await user.type(within(dialog).getByLabelText('Name'), 'Herz');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await screen.findByRole('link', { name: 'Herz' });

    expect(names()).toEqual(['Anatomie', 'Herz', 'Pharmakologie']);
    expect(rows()[1]).toHaveAttribute('data-depth', '1');
    const decks = await store.decks.list();
    const anatomie = decks.find((d) => d.name === 'Anatomie')!;
    expect(decks.find((d) => d.name === 'Herz')!.parentId).toBe(anatomie.id);
  });

  it('collapses sub-decks on every level, also after coming back', async () => {
    const a = await store.decks.create({ parentId: null, name: 'A' });
    const a1 = await store.decks.create({ parentId: a.id, name: 'A1' });
    await store.decks.create({ parentId: a1.id, name: 'A1a' });
    await store.decks.create({ parentId: null, name: 'B' });
    const user = userEvent.setup();
    const { router } = await renderApp('/decks');
    await screen.findByRole('link', { name: 'A1a' });
    const toggle = (name: string) =>
      screen.getByRole('button', { name: `Unterstapel von ${name}` });
    expect(screen.queryByRole('button', { name: 'Unterstapel von B' })).toBeNull();

    await user.click(toggle('A1'));
    expect(names()).toEqual(['A', 'A1', 'B']);
    await user.click(toggle('A'));
    expect(names()).toEqual(['A', 'B']);
    expect(toggle('A')).toHaveAttribute('aria-expanded', 'false');

    await act(() => router.navigate({ to: '/daten' }));
    await waitFor(() => expect(screen.queryByTestId('deck-tree')).toBeNull());
    await act(() => router.navigate({ to: '/decks' }));
    await screen.findByRole('link', { name: 'A' });
    expect(names()).toEqual(['A', 'B']);

    // The inner deck keeps its own state.
    await user.click(toggle('A'));
    expect(names()).toEqual(['A', 'A1', 'B']);
  });

  it('expands a collapsed deck when a deck is moved or created inside it', async () => {
    const a = await store.decks.create({ parentId: null, name: 'A' });
    await store.decks.create({ parentId: a.id, name: 'A1' });
    await store.decks.create({ parentId: null, name: 'B' });
    const user = userEvent.setup();
    await renderApp('/decks');
    await screen.findByRole('link', { name: 'A1' });
    const toggle = () => screen.getByRole('button', { name: 'Unterstapel von A' });
    await user.click(toggle());
    await editMode(user);

    await user.click((await options(user, 'B')).getByRole('button', { name: 'Einrücken' }));
    await waitFor(() => expect(names()).toEqual(['A', 'A1', 'B']));

    await user.click(toggle());
    await user.click(
      (await options(user, 'A')).getByRole('button', { name: 'Unterstapel anlegen' }),
    );
    await user.type(screen.getByLabelText('Name'), 'C');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByRole('link', { name: 'C' });
    expect(names()).toEqual(['A', 'A1', 'B', 'C']);
  });

  it('renames and colors a deck with a color of its own', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'Anatomie');

    await editMode(user);
    await user.click(
      (await options(user, 'Anatomie')).getByRole('button', { name: 'Name, Farbe und Symbol' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Stapel bearbeiten' });
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Anatomie 1');
    fireEvent.change(within(dialog).getByLabelText('Eigene Farbe'), {
      target: { value: '#12ab34' },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await screen.findByRole('link', { name: 'Anatomie 1' });
    await waitFor(async () => {
      const [deck] = await store.decks.list();
      expect(deck).toMatchObject({ name: 'Anatomie 1', color: '#12ab34' });
    });
  });

  it('picks a suggested color and can clear it again', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'Anatomie');
    await editMode(user);
    await user.click(
      (await options(user, 'Anatomie')).getByRole('button', { name: 'Name, Farbe und Symbol' }),
    );
    await user.click(screen.getByRole('button', { name: 'Blau' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect((await store.decks.list())[0]!.color).toBe('#1d4ed8'));

    await user.click(
      (await options(user, 'Anatomie')).getByRole('button', { name: 'Name, Farbe und Symbol' }),
    );
    await user.click(screen.getByRole('button', { name: 'Farbe automatisch' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect((await store.decks.list())[0]!.color).toBeUndefined());
  });

  it('reorders by keyboard and changes exactly one position', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'A');
    await createDeck(user, 'B');
    await createDeck(user, 'C');
    const before = new Map((await store.decks.list()).map((d) => [d.name, d.position]));

    await editMode(user);
    const button = (await options(user, 'C')).getByRole('button', { name: 'Hoch' });
    button.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(names()).toEqual(['A', 'C', 'B']));

    const after = new Map((await store.decks.list()).map((d) => [d.name, d.position]));
    const changed = [...after].filter(([name, position]) => before.get(name) !== position);
    expect(changed.map(([name]) => name)).toEqual(['C']);
  });

  it('nests with indent and unnests with outdent; the first row cannot be indented', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'A');
    await createDeck(user, 'B');
    await editMode(user);
    expect((await options(user, 'A')).getByRole('button', { name: 'Einrücken' })).toBeDisabled();

    await user.click((await options(user, 'B')).getByRole('button', { name: 'Einrücken' }));
    await waitFor(() => expect(rows()[1]).toHaveAttribute('data-depth', '1'));
    expect(within(rows()[1]!).getByText('Ebene 2')).toBeInTheDocument();
    expect((await options(user, 'B')).getByRole('button', { name: 'Einrücken' })).toBeDisabled();

    await user.click((await options(user, 'B')).getByRole('button', { name: 'Ausrücken' }));
    await waitFor(() => expect(rows()[1]).toHaveAttribute('data-depth', '0'));
  });

  it('refuses to move a deck into its own subtree (store guard)', async () => {
    const parent = await store.decks.create({ parentId: null, name: 'P' });
    const child = await store.decks.create({ parentId: parent.id, name: 'K' });
    await expect(store.decks.move(parent.id, child.id, 'a5')).rejects.toThrow();
    await renderApp('/decks');
    await screen.findByRole('link', { name: 'K' });
    // the UI offers no such move: the parent cannot be indented below its own child
    const user = userEvent.setup();
    await editMode(user);
    expect((await options(user, 'P')).getByRole('button', { name: 'Einrücken' })).toBeDisabled();
  });

  it('logs a failed action to the ring buffer and shows the error', async () => {
    ring.clear();
    store = {
      ...store,
      decks: {
        ...store.decks,
        create: () => Promise.reject(new KarteiError('storage_quota', 'full')),
      },
    };
    const user = userEvent.setup();
    await renderApp('/decks');
    await user.click(await screen.findByRole('button', { name: 'Neuer Stapel' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'A');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    // The input survives, and the message says what helps.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('kein Speicherplatz');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('A');
    const entry = ring.entries().find((e) => e.msg === 'action failed');
    expect(entry?.fields).toMatchObject({ code: 'storage_quota', area: 'decks' });
  });

  it('soft-deletes after confirmation, including sub-decks', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'A');
    await editMode(user);
    await user.click(
      (await options(user, 'A')).getByRole('button', { name: 'Unterstapel anlegen' }),
    );
    await user.type(screen.getByLabelText('Name'), 'A1');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByRole('link', { name: 'A1' });

    await user.click((await options(user, 'A')).getByRole('button', { name: 'Stapel löschen' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.getByRole('link', { name: 'A' })).toBeInTheDocument();

    await user.click((await options(user, 'A')).getByRole('button', { name: 'Stapel löschen' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Löschen' }),
    );
    expect(await screen.findByText('Noch keine Stapel. Lege den ersten an.')).toBeInTheDocument();
    expect(await store.decks.list()).toEqual([]);
  });

  it('opens a deck from the tree', async () => {
    const user = userEvent.setup();
    await renderApp('/decks');
    await createDeck(user, 'Anatomie');
    await user.click(screen.getByRole('link', { name: 'Anatomie' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Anatomie' })).toBeInTheDocument();
  });
});
