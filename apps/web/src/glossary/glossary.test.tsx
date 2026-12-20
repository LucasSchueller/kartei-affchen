import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { renderMarkdown } from '@kartei/content';
import type { Glossary, GlossaryEntry, KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { GlossaryLayer } from './GlossaryLayer';
import { learnEntriesAsCards } from './learnAsCards';

let restore: () => void;
let store: KarteiStore;
let glossary: Glossary;
let infarkt: GlossaryEntry;
let atem: GlossaryEntry;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  const source = await store.sources.create({ short: 'Pschy', title: 'Pschyrembel' });
  glossary = await store.glossaries.create({ name: 'Klinik', defaultSourceId: source.id });
  infarkt = await store.glossaryEntries.create({
    glossaryId: glossary.id,
    term: 'Herzinfarkt',
    synonyms: ['Myokardinfarkt'],
    latin: 'Infarctus myocardii',
    short: 'Absterben von Herzmuskelgewebe.',
    long: 'Ausführlich: **Verschluss** eines Herzkranzgefäßes.',
    sources: [],
  });
  atem = await store.glossaryEntries.create({
    glossaryId: glossary.id,
    term: 'Atemwege',
    synonyms: [],
    short: 'Weg der Luft.',
    sources: [],
  });
});

afterEach(() => {
  store.close();
  restore();
});

async function renderLayer(
  html: string,
  settings: { autoLinkGlossary: 'off' | 'first' | 'all'; glossaryIds?: string[] },
) {
  const i18n = await initI18n();
  const user = userEvent.setup();
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <GlossaryLayer settings={{ glossaryIds: [], ...settings }}>
            <button type="button">davor</button>
            <div data-testid="content" dangerouslySetInnerHTML={{ __html: html }} />
          </GlossaryLayer>
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return user;
}

const terms = () => document.querySelectorAll('.ka-glossary[data-glossary-entry]');

describe('glossary layer: auto-linking', () => {
  const text = '<div class="markdown"><p>Herzinfarkt ist ein Herzinfarkt. Atemwege frei.</p></div>';

  it('links nothing when off', async () => {
    await renderLayer(text, { autoLinkGlossary: 'off' });
    await screen.findByTestId('content');
    await new Promise((r) => setTimeout(r, 50));
    expect(terms()).toHaveLength(0);
  });

  it('links only the first occurrence per entry in mode first', async () => {
    await renderLayer(text, { autoLinkGlossary: 'first' });
    await waitFor(() => expect(terms()).toHaveLength(2));
    expect([...terms()].map((s) => s.textContent)).toEqual(['Herzinfarkt', 'Atemwege']);
  });

  it('links every occurrence in mode all, synonyms and Latin included', async () => {
    await renderLayer(
      '<div class="markdown"><p>Herzinfarkt, Myokardinfarkt, Infarctus myocardii, Herzinfarkt</p></div>',
      { autoLinkGlossary: 'all' },
    );
    await waitFor(() => expect(terms()).toHaveLength(4));
  });

  it('counts front and back separately', async () => {
    await renderLayer(
      '<section><div class="markdown"><p>Herzinfarkt</p></div></section><section><div class="markdown"><p>Herzinfarkt</p></div></section>',
      { autoLinkGlossary: 'first' },
    );
    await waitFor(() => expect(terms()).toHaveLength(2));
  });

  it('does not link inside cloze gaps, code, links or headings', async () => {
    const html = renderMarkdown(
      [
        '{{c1::Herzinfarkt}} und `Herzinfarkt` und [Herzinfarkt](https://example.org)',
        '',
        '## Herzinfarkt',
        '',
        'Atemwege',
      ].join('\n'),
      { cloze: { active: [1], reveal: false } },
    );
    await renderLayer(`<div class="markdown">${html}</div>`, { autoLinkGlossary: 'all' });
    await waitFor(() => expect(terms()).toHaveLength(1));
    expect(terms()[0]?.textContent).toBe('Atemwege');
  });

  it('does not reveal a revealed cloze either', async () => {
    const html = renderMarkdown('Antwort: {{c1::Herzinfarkt}}', {
      cloze: { active: [1], reveal: true },
    });
    await renderLayer(`<div class="markdown">${html}</div>`, { autoLinkGlossary: 'all' });
    await screen.findByTestId('content');
    await new Promise((r) => setTimeout(r, 50));
    expect(terms()).toHaveLength(0);
  });

  it('only links the glossaries selected in the preset', async () => {
    const other = await store.glossaries.create({ name: 'Anderes' });
    await store.glossaryEntries.create({
      glossaryId: other.id,
      term: 'Blutdruck',
      synonyms: [],
      short: 'Druck.',
      sources: [],
    });
    await renderLayer('<div class="markdown"><p>Blutdruck und Herzinfarkt</p></div>', {
      autoLinkGlossary: 'all',
      glossaryIds: [other.id],
    });
    await waitFor(() => expect(terms()).toHaveLength(1));
    expect(terms()[0]?.textContent).toBe('Blutdruck');
  });

  it('shows an unresolvable reference as quiet plain text', async () => {
    const html = renderMarkdown('Siehe [[g:Gibtesnicht]] und [[g:Herzinfarkt|der Infarkt]].');
    await renderLayer(`<div class="markdown">${html}</div>`, { autoLinkGlossary: 'off' });
    await waitFor(() => expect(terms()).toHaveLength(1));
    expect(terms()[0]?.textContent).toBe('der Infarkt');
    const missing = document.querySelector('.ka-glossary--unresolved');
    expect(missing?.textContent).toBe('Gibtesnicht');
    expect(missing?.getAttribute('role')).toBeNull();
  });
});

describe('glossary popup', () => {
  const html = '<div class="markdown"><p>Der Herzinfarkt ist gefährlich.</p></div>';

  it('opens on tap with term, Latin, short text and the default source', async () => {
    const user = await renderLayer(html, { autoLinkGlossary: 'first' });
    await user.click(await screen.findByRole('button', { name: 'Herzinfarkt' }));
    const popup = await screen.findByRole('dialog', { name: 'Herzinfarkt' });
    expect(within(popup).getByText('Infarctus myocardii')).toBeVisible();
    expect(within(popup).getByText('Absterben von Herzmuskelgewebe.')).toBeVisible();
    expect(within(popup).getByText('Pschy')).toBeVisible();
  });

  it('opens with Enter and closes with Escape, focus returns to the term', async () => {
    const user = await renderLayer(html, { autoLinkGlossary: 'first' });
    const term = await screen.findByRole('button', { name: 'Herzinfarkt' });
    term.focus();
    await user.keyboard('{Enter}');
    const popup = await screen.findByRole('dialog', { name: 'Herzinfarkt' });
    expect(popup).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(term).toHaveFocus();
  });

  it('shows the whole entry with "Mehr" and Escape returns to the term', async () => {
    const user = await renderLayer(html, { autoLinkGlossary: 'first' });
    const term = await screen.findByRole('button', { name: 'Herzinfarkt' });
    await user.click(term);
    await user.click(await screen.findByRole('button', { name: /Mehr/ }));
    const overlay = await screen.findByRole('dialog', { name: 'Herzinfarkt' });
    expect(within(overlay).getByText('Verschluss')).toBeVisible();
    expect(within(overlay).getByText('Auch: Myokardinfarkt')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(term).toHaveFocus();
  });

  it('keeps keys away from the surrounding shortcuts while open', async () => {
    const seen: string[] = [];
    const onKey = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener('keydown', onKey);
    const user = await renderLayer(html, { autoLinkGlossary: 'first' });
    await user.click(await screen.findByRole('button', { name: 'Herzinfarkt' }));
    await screen.findByRole('dialog');
    await user.keyboard('1');
    window.removeEventListener('keydown', onKey);
    expect(seen).not.toContain('1');
  });
});

describe('learn as cards', () => {
  it('creates basic notes once and finds them again on the second run', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klinik' });
    const entries = [infarkt, atem];
    const first = await learnEntriesAsCards(store, { entries, deckId: deck.id, withLatin: true });
    expect(first).toEqual({ created: 3, existing: 0, incomplete: 0 });
    const second = await learnEntriesAsCards(store, { entries, deckId: deck.id, withLatin: true });
    expect(second).toEqual({ created: 0, existing: 3, incomplete: 0 });
    const notes = await store.notes.listByDecks([deck.id]);
    expect(notes.map((n) => n.externalId).sort()).toEqual(
      [
        `glossary:${atem.id}:term`,
        `glossary:${infarkt.id}:latin`,
        `glossary:${infarkt.id}:term`,
      ].sort(),
    );
    const note = notes.find((n) => n.externalId === `glossary:${infarkt.id}:latin`);
    expect(note?.fields).toMatchObject({ front: 'Infarctus myocardii', back: 'Herzinfarkt' });
  });

  it('skips entries without an explanation instead of creating empty cards', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klinik' });
    const empty = await store.glossaryEntries.create({
      glossaryId: glossary.id,
      term: 'Leer',
      synonyms: [],
      short: '',
      sources: [],
    });
    const result = await learnEntriesAsCards(store, {
      entries: [empty],
      deckId: deck.id,
      withLatin: false,
    });
    expect(result).toEqual({ created: 0, existing: 0, incomplete: 1 });
    expect(await store.notes.listByDecks([deck.id])).toHaveLength(0);
  });

  it('runs twice from the page without duplicates', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klinik' });
    const i18n = await initI18n();
    const router = createAppRouter(
      createMemoryHistory({ initialEntries: [`/glossar/${glossary.id}`] }),
    );
    render(
      <I18nextProvider i18n={i18n}>
        <App>
          <StoreProvider store={store}>
            <AppRouter router={router} />
          </StoreProvider>
        </App>
      </I18nextProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Als Karten lernen' }));
    const run = await screen.findByRole('button', { name: 'Karten anlegen' });
    await user.click(run);
    expect(await screen.findByRole('status')).toHaveTextContent('2 neu angelegt, 0 gab es schon.');
    await user.click(run);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('0 neu angelegt, 2 gab es schon.'),
    );
    expect(await store.notes.listByDecks([deck.id])).toHaveLength(2);
  });
});

describe('glossary pages and tool', () => {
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
    return userEvent.setup();
  }

  it('creates an entry and finds it through the search', async () => {
    const user = await renderApp(`/glossar/${glossary.id}`);
    await user.click(await screen.findByRole('button', { name: 'Neuer Eintrag' }));
    await user.type(screen.getByLabelText('Begriff'), 'Pneumothorax');
    await user.type(screen.getByLabelText('Synonyme'), 'Luftbrust, Pneu');
    await user.type(screen.getByLabelText('Kurzerklärung'), 'Luft im Pleuraspalt.');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Pneumothorax')).toBeVisible();
    const list = screen.getByRole('list', { name: 'Einträge' });
    const saved = (await store.glossaryEntries.listByGlossary(glossary.id)).find(
      (e) => e.term === 'Pneumothorax',
    );
    expect(saved?.synonyms).toEqual(['Luftbrust', 'Pneu']);
    await user.type(screen.getByLabelText('Einträge durchsuchen'), 'luftbrust');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });

  it('requires a term', async () => {
    const user = await renderApp(`/glossar/${glossary.id}`);
    await user.click(await screen.findByRole('button', { name: 'Neuer Eintrag' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bitte einen Begriff angeben.');
  });

  it('inserts a glossary reference at the cursor from the note editor', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klinik' });
    const user = await renderApp(`/decks/${deck.id}/notes/new`);
    const front = await screen.findByLabelText('Vorderseite');
    await user.type(front, 'Was ist ein Infarkt?');
    const tools = screen.getAllByRole('button', { name: 'Glossar-Verweis' });
    await user.click(tools[0] as HTMLElement);
    await user.type(screen.getByLabelText('Begriff suchen'), 'myokard');
    await user.click(await screen.findByRole('button', { name: /Herzinfarkt/ }));
    await waitFor(() =>
      expect(front).toHaveValue(`Was ist ein Infarkt?[[g:${infarkt.id}|Herzinfarkt]]`),
    );
  });

  it('uses the selected text as link text', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klinik' });
    const user = await renderApp(`/decks/${deck.id}/notes/new`);
    const front = await screen.findByLabelText<HTMLTextAreaElement>('Vorderseite');
    await user.type(front, 'Infarkt');
    front.setSelectionRange(0, 7);
    await user.click(screen.getAllByRole('button', { name: 'Glossar-Verweis' })[0] as HTMLElement);
    await user.type(screen.getByLabelText('Begriff suchen'), 'herz');
    await user.click(await screen.findByRole('button', { name: /Herzinfarkt/ }));
    await waitFor(() => expect(front).toHaveValue(`[[g:${infarkt.id}|Infarkt]]`));
  });

  it('offers the glossaries as a preset setting', async () => {
    const preset = await store.presets.create({ name: 'Mit Glossar', settings: {} });
    const user = await renderApp(`/presets/${preset.id}`);
    const group = await screen.findByRole('group', { name: 'Glossare dieses Presets' });
    await user.click(await within(group).findByRole('checkbox', { name: 'Klinik' }));
    await waitFor(async () =>
      expect((await store.presets.get(preset.id))?.settings.glossaryIds).toEqual([glossary.id]),
    );
  });
});
