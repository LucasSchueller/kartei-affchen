import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { type Deck, type KarteiStore, type Note } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { closeMore, openMore } from '../notes/testHarness';
import { addBasicNote } from '../study/testUtils';
import { linkedCardsFor } from './data';
import { LinksBox } from './LinksBox';
import { NoteRefPreview } from './NoteRefPreview';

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

async function renderPlain(ui: ReactNode) {
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>{ui}</StoreProvider>
    </I18nextProvider>,
  );
}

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

async function pair(kind = 'causeOf') {
  const a = await addBasicNote(store, deck, 'Sepsis', 'Systemische Entzündung');
  const b = await addBasicNote(store, deck, 'Organversagen', 'Ausfall von Organen');
  const link = await store.links.create({ fromNoteId: a.note.id, to: { noteId: b.note.id }, kind });
  return { a, b, link };
}

describe('link box (ADR 0019 section 3)', () => {
  it('shows the link on A and the back reference on B with the inverse label', async () => {
    const { a, b } = await pair('causeOf');
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={a.note.id} />
      </NoteRefPreview>,
    );
    const box = await screen.findByTestId('links-box');
    expect(within(box).getByText('Ursache von')).toBeVisible();
    expect(within(box).getByText('Organversagen')).toBeVisible();
    expect(within(box).getByText('Stapel: Anatomie')).toBeVisible();
    // Nothing was stored for the other direction.
    expect(await store.links.listFrom(b.note.id)).toHaveLength(0);
  });

  it('shows the back reference on B with the backward label', async () => {
    const { b } = await pair('causeOf');
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={b.note.id} />
      </NoteRefPreview>,
    );
    const box = await screen.findByTestId('links-box');
    expect(within(box).getByText('Folge von')).toBeVisible();
    expect(within(box).getByText('Sepsis')).toBeVisible();
  });

  it('labels custom kinds with their own inverse label and unknown kinds with the key', async () => {
    const { a, b } = await pair('hint');
    await store.settings.updateUser({
      linkKinds: [{ key: 'hint', label: 'Merkhilfe für', inverseLabel: 'Merkhilfe von' }],
    });
    await store.links.create({
      fromNoteId: a.note.id,
      to: { noteId: b.note.id },
      kind: 'fromPackage',
    });
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={b.note.id} />
      </NoteRefPreview>,
    );
    const box = await screen.findByTestId('links-box');
    expect(within(box).getByText('Merkhilfe von')).toBeVisible();
    expect(within(box).getByText('fromPackage')).toBeVisible();
  });

  it('filters links whose target note was deleted, in both directions', async () => {
    const { a, b } = await pair('seeAlso');
    await store.notes.softDelete(b.note.id);
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={a.note.id} />
      </NoteRefPreview>,
    );
    // Give the live query time to answer; the box stays away.
    await waitFor(() => expect(screen.queryByTestId('links-box')).toBeNull());
  });

  it('filters a back reference whose source note was deleted', async () => {
    const { a, b } = await pair('seeAlso');
    // Deleting A removes its outgoing link; a second stored link from a restored copy is the
    // case the filter exists for: the link record outlives its source.
    await store.links.create({ fromNoteId: a.note.id, to: { noteId: b.note.id }, kind: 'seeAlso' });
    await store.notes.softDelete(a.note.id);
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={b.note.id} />
      </NoteRefPreview>,
    );
    await waitFor(() => expect(screen.queryByTestId('links-box')).toBeNull());
  });

  it('opens the preview with front and back of the first card and closes with Escape', async () => {
    const { a } = await pair('seeAlso');
    const user = userEvent.setup();
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={a.note.id} />
      </NoteRefPreview>,
    );
    await user.click(await screen.findByRole('button', { name: /Vorschau: Organversagen/ }));
    const dialog = await screen.findByTestId('note-preview');
    expect(await within(dialog).findByTestId('note-preview-front')).toHaveTextContent(
      'Organversagen',
    );
    expect(within(dialog).getByTestId('note-preview-back')).toHaveTextContent(
      'Ausfall von Organen',
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('note-preview')).toBeNull());
  });

  it('is modal, focuses the dialog, keeps Tab inside and returns focus to the trigger on close', async () => {
    const { a } = await pair('seeAlso');
    const user = userEvent.setup();
    await renderPlain(
      <NoteRefPreview>
        <LinksBox noteId={a.note.id} />
      </NoteRefPreview>,
    );
    const trigger = await screen.findByRole('button', { name: /Vorschau: Organversagen/ });
    await user.click(trigger);
    const dialog = await screen.findByTestId('note-preview');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const close = within(dialog).getByRole('button', { name: 'Schließen' });
    await waitFor(() => expect(close).toHaveFocus());
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('note-preview')).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it('opens the same preview from a [[n:...]] reference in the text', async () => {
    const { b } = await pair('seeAlso');
    const user = userEvent.setup();
    await renderPlain(
      <NoteRefPreview>
        <p>
          Siehe{' '}
          <a className="ka-note-ref" data-note-ref={b.note.id}>
            Organversagen
          </a>
        </p>
      </NoteRefPreview>,
    );
    await user.click(screen.getByText('Organversagen'));
    expect(await screen.findByTestId('note-preview-back')).toHaveTextContent('Ausfall von Organen');
  });

  it('tells about a reference to a note that no longer exists', async () => {
    const { b } = await pair('seeAlso');
    await store.notes.softDelete(b.note.id);
    const user = userEvent.setup();
    await renderPlain(
      <NoteRefPreview>
        <a className="ka-note-ref" data-note-ref={b.note.id}>
          weg
        </a>
      </NoteRefPreview>,
    );
    await user.click(screen.getByText('weg'));
    expect(await screen.findByText('Diese Karte gibt es nicht (mehr).')).toBeVisible();
  });
});

describe('linked from (deck page)', () => {
  it('lists the notes that link to the deck', async () => {
    const a = await addBasicNote(store, deck, 'Sepsis', 'x');
    const other = await store.decks.create({ parentId: null, name: 'Pharmakologie' });
    await store.links.create({
      fromNoteId: a.note.id,
      to: { deckId: other.id },
      kind: 'relevantFor',
    });
    await renderApp(`/decks/${other.id}`);
    const list = await screen.findByTestId('linked-from');
    expect(within(list).getByText('Sepsis')).toBeVisible();
    // Deck targets show no back reference on notes: the label is the forward one.
    expect(within(list).getByText(/auch relevant für/)).toBeVisible();
  });
});

describe('linkedCardsFor (ADR 0019 section 3, failure round)', () => {
  async function note(front: string, reverse = false): Promise<Note & { cardIds: string[] }> {
    const r = await addBasicNote(store, deck, front, 'b', reverse);
    return { ...r.note, cardIds: r.cards.sort((x, y) => x.ordinal - y.ordinal).map((c) => c.id) };
  }

  it('returns outgoing before incoming, the first card per note, note targets only', async () => {
    const a = await note('A');
    const out = await note('Aus', true);
    const inc = await note('Ein');
    await store.links.create({ fromNoteId: inc.id, to: { noteId: a.id }, kind: 'seeAlso' });
    await store.links.create({ fromNoteId: a.id, to: { noteId: out.id }, kind: 'seeAlso' });
    await store.links.create({ fromNoteId: a.id, to: { deckId: deck.id }, kind: 'seeAlso' });
    const ids = await linkedCardsFor(store)(a.cardIds[0] ?? '');
    expect(ids).toEqual([out.cardIds[0], inc.cardIds[0]]);
  });

  it('takes the next card when the first is suspended and skips deleted notes', async () => {
    const a = await note('A');
    const out = await note('Aus', true);
    const gone = await note('Weg');
    await store.links.create({ fromNoteId: a.id, to: { noteId: out.id }, kind: 'seeAlso' });
    await store.links.create({ fromNoteId: a.id, to: { noteId: gone.id }, kind: 'seeAlso' });
    await store.cards.update(out.cardIds[0] ?? '', { suspended: true });
    await store.notes.softDelete(gone.id);
    expect(await linkedCardsFor(store)(a.cardIds[0] ?? '')).toEqual([out.cardIds[1]]);
  });
});

describe('note editor links section', () => {
  it('links a note found by search with a kind and text, then removes it again', async () => {
    const a = await addBasicNote(store, deck, 'Sepsis', 'x');
    const b = await addBasicNote(store, deck, 'Organversagen', 'y');
    const user = userEvent.setup();
    await renderApp(`/notes/${a.note.id}`);
    await openMore(user, 'Verknüpfungen');
    const editor = await screen.findByTestId('links-editor');
    await user.type(within(editor).getByLabelText('Notiz suchen'), 'organ');
    await user.click(
      await within(editor).findByRole('button', { name: 'Organversagen auswählen' }),
    );
    await user.selectOptions(within(editor).getByLabelText('Art'), 'Ursache von');
    await user.type(within(editor).getByLabelText('Notiz zur Verknüpfung'), 'häufig');
    await user.click(within(editor).getByRole('button', { name: 'Verknüpfung hinzufügen' }));
    await closeMore(user);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect(await store.links.listFrom(a.note.id)).toHaveLength(1));
    const [link] = await store.links.listFrom(a.note.id);
    expect(link).toMatchObject({ to: { noteId: b.note.id }, kind: 'causeOf', note: 'häufig' });

    // Back in the editor the stored link is listed and can be removed.
    cleanup();
    await renderApp(`/notes/${a.note.id}`);
    await openMore(user, 'Verknüpfungen');
    const again = (await screen.findAllByTestId('links-editor')).at(-1);
    expect(again).toBeDefined();
    await user.click(
      await within(again as HTMLElement).findByRole('button', {
        name: 'Verknüpfung zu Organversagen entfernen',
      }),
    );
    await closeMore(user);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect(await store.links.listFrom(a.note.id)).toHaveLength(0));
  });

  it('links a deck and a tag, and stores links of a new note after it exists', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    await user.type(await screen.findByLabelText('Vorderseite'), 'Neu');
    await user.type(screen.getByLabelText('Rückseite'), 'Alt');
    await openMore(user, 'Verknüpfungen');
    const editor = await screen.findByTestId('links-editor');
    await user.selectOptions(within(editor).getByLabelText('Ziel'), 'Stapel');
    await user.selectOptions(within(editor).getByLabelText('Stapel'), 'Anatomie');
    await user.click(within(editor).getByRole('button', { name: 'Verknüpfung hinzufügen' }));
    await user.selectOptions(within(editor).getByLabelText('Ziel'), 'Tag');
    await user.type(within(editor).getByLabelText('Tag'), 'sepsis');
    await user.click(within(editor).getByRole('button', { name: 'Verknüpfung hinzufügen' }));
    await closeMore(user);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect(await store.links.listToDeck(deck.id)).toHaveLength(1));
    expect(await store.links.listToTag('sepsis')).toHaveLength(1);
  });
});

describe('note editor link drafts', () => {
  async function addTagLink(user: ReturnType<typeof userEvent.setup>, tag: string) {
    const editor = await screen.findByTestId('links-editor');
    await user.selectOptions(within(editor).getByLabelText('Ziel'), 'Tag');
    await user.clear(within(editor).getByLabelText('Tag'));
    await user.type(within(editor).getByLabelText('Tag'), tag);
    await user.click(within(editor).getByRole('button', { name: 'Verknüpfung hinzufügen' }));
  }

  it('does not create the note or written links twice when a retry follows a failed link write', async () => {
    const user = userEvent.setup();
    await renderApp(`/decks/${deck.id}/notes/new`);
    await user.type(await screen.findByLabelText('Vorderseite'), 'Neu');
    await user.type(screen.getByLabelText('Rückseite'), 'Alt');
    await openMore(user, 'Verknüpfungen');
    await addTagLink(user, 'eins');
    await addTagLink(user, 'zwei');
    const original = store.links.create.bind(store.links);
    let calls = 0;
    const spy = vi.spyOn(store.links, 'create').mockImplementation((input) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error('disk full')) : original(input);
    });
    await closeMore(user);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await screen.findAllByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () => expect(await store.links.listToTag('zwei')).toHaveLength(1));
    expect(await store.notes.listByDecks([deck.id])).toHaveLength(1);
    expect(await store.links.listToTag('eins')).toHaveLength(1);
  });

  it('keeps unsaved link drafts when the note is emitted again by the live query', async () => {
    const a = await addBasicNote(store, deck, 'Sepsis', 'x');
    const user = userEvent.setup();
    await renderApp(`/notes/${a.note.id}`);
    await openMore(user, 'Verknüpfungen');
    await addTagLink(user, 'entwurf');
    const editor = screen.getByTestId('links-editor');
    expect(within(editor).getByText('entwurf', { exact: false })).toBeVisible();
    await store.notes.update(a.note.id, { tags: ['andere'] }, [{ ordinal: 1, key: 'fwd' }]);
    await new Promise((r) => setTimeout(r, 300));
    expect(
      within(screen.getByTestId('links-editor')).getByText('entwurf', { exact: false }),
    ).toBeVisible();
  });
});

describe('custom link kinds in the settings', () => {
  it('adds a kind by its name alone, rejects the same name, and keeps keys apart', async () => {
    const user = userEvent.setup();
    await renderApp('/einstellungen/verknuepfungsarten');
    const openSheet = async () => {
      const create = await screen.findByRole('button', { name: 'Neue Verknüpfungsart' });
      await waitFor(() => expect(create).toBeEnabled());
      await user.click(create);
      return within(await screen.findByRole('dialog', { name: 'Neue Verknüpfungsart' }));
    };
    let sheet = await openSheet();
    await user.type(sheet.getByLabelText('Bezeichnung'), 'Merkhilfe für');
    await user.type(sheet.getByLabelText('Andersherum gelesen (freiwillig)'), 'Merkhilfe von');
    await user.click(sheet.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () =>
      expect((await store.settings.getUser()).linkKinds).toEqual([
        { key: 'merkhilfe-fuer', label: 'Merkhilfe für', inverseLabel: 'Merkhilfe von' },
      ]),
    );
    expect(await screen.findByTestId('custom-kinds')).toHaveTextContent('Merkhilfe für');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    sheet = await openSheet();
    const label = sheet.getByLabelText('Bezeichnung');
    await user.type(label, 'merkhilfe für');
    await user.click(sheet.getByRole('button', { name: 'Speichern' }));
    expect(await sheet.findByRole('alert')).toHaveTextContent('Diese Bezeichnung gibt es schon.');
    // Another name with the same letters gets its own key.
    await user.clear(label);
    await user.type(label, 'Merkhilfe für!');
    await user.click(sheet.getByRole('button', { name: 'Speichern' }));
    await waitFor(async () =>
      expect((await store.settings.getUser()).linkKinds?.at(-1)?.key).toBe('merkhilfe-fuer-2'),
    );
  });
});
