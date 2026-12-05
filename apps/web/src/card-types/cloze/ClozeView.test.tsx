import { useState } from 'react';
import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { ClozeFields } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { initI18n } from '../../i18n';
import { AppRouter, createAppRouter } from '../../router';
import { StoreProvider } from '../../store/StoreProvider';
import { clozeView } from './ClozeView';

configure({ asyncUtilTimeout: 5000 });

const Editor = clozeView.Editor;
let latest: ClozeFields;

function Harness({ initial }: { initial: ClozeFields }) {
  const [fields, setFields] = useState(initial);
  latest = fields;
  return <Editor fields={fields} onChange={setFields} issues={[]} />;
}

async function renderEditor(initial: ClozeFields) {
  const i18n = await initI18n();
  return render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={createMemoryStore()}>
        <Harness initial={initial} />
      </StoreProvider>
    </I18nextProvider>,
  );
}

/** The editor restores the selection in an animation frame; wait for it before selecting again. */
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function select(area: HTMLTextAreaElement, text: string) {
  const start = area.value.indexOf(text);
  area.focus();
  area.setSelectionRange(start, start + text.length);
}

describe('cloze editor', () => {
  it('wraps the selection with the button, the shortcut and the same-number variant', async () => {
    const user = userEvent.setup();
    await renderEditor({ text: 'Aspirin hemmt COX und Thrombozyten', mode: 'perCloze' });
    const area = screen.getByLabelText<HTMLTextAreaElement>('Text mit Lücken');

    select(area, 'Aspirin');
    await user.click(screen.getByRole('button', { name: 'Lücke' }));
    expect(latest.text).toBe('{{c1::Aspirin}} hemmt COX und Thrombozyten');
    await frame();

    select(area, 'COX');
    await user.keyboard('{Control>}{Shift>}[KeyC]{/Shift}{/Control}');
    expect(latest.text).toBe('{{c1::Aspirin}} hemmt {{c2::COX}} und Thrombozyten');
    await frame();

    select(area, 'Thrombozyten');
    await user.keyboard('{Control>}{Alt>}{Shift>}[KeyC]{/Shift}{/Alt}{/Control}');
    expect(latest.text).toBe('{{c1::Aspirin}} hemmt {{c2::COX}} und {{c2::Thrombozyten}}');
    await frame();

    select(area, 'hemmt');
    await user.click(screen.getByRole('button', { name: 'Gleiche Lücke' }));
    expect(latest.text).toContain('{{c2::hemmt}}');
  });

  it('shows one hidden preview per cloze number, or a single one in "all in one" mode', async () => {
    const user = userEvent.setup();
    await renderEditor({
      text: '{{c1::A::Buchstabe}} und {{c2::B}} und {{c1::C}}',
      mode: 'perCloze',
    });
    const previews = screen.getByTestId('cloze-previews');
    const groups = within(previews).getAllByRole('group');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent('[Buchstabe] und B und […]');
    expect(groups[1]).toHaveTextContent('A und […] und C');

    await user.click(screen.getByRole('radio', { name: 'Alle Lücken in einer Karte' }));
    expect(latest.mode).toBe('single');
    const single = within(screen.getByTestId('cloze-previews')).getAllByRole('group');
    expect(single).toHaveLength(1);
    expect(single[0]).toHaveTextContent('[Buchstabe] und […] und […]');
  });
});

describe('cloze study view', () => {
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

  async function studyNote(mode: ClozeFields['mode'], cards: { ordinal: number; key: string }[]) {
    const preset = await store.presets.create({
      name: 'Alle',
      settings: { selection: 'all', order: 'fixed' },
    });
    const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
    await store.decks.update(deck.id, { presetId: preset.id });
    await store.notes.create(
      {
        deckId: deck.id,
        type: 'cloze',
        typeVersion: 1,
        fields: { text: '{{c1::Eins::Zahl}} und {{c2::Zwei::Zahl}}', mode },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      cards,
    );
    const i18n = await initI18n();
    const router = createAppRouter(createMemoryHistory({ initialEntries: [`/study/${deck.id}`] }));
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

  it('hides only the active cloze with its hint and highlights it after revealing', async () => {
    const user = userEvent.setup();
    await studyNote('perCloze', [{ ordinal: 2, key: 'c2' }]);
    const card = await screen.findByTestId('study-card');
    expect(card).toHaveTextContent('Eins und [Zahl]');
    expect(card.querySelector('.cloze-hidden')).not.toBeNull();
    expect(card).not.toHaveTextContent('Zwei');
    await user.keyboard(' ');
    await waitFor(() => expect(card.querySelector('.cloze-revealed')).toHaveTextContent('Zwei'));
    expect(card.querySelector('.cloze-hidden')).toBeNull();
  });

  it('hides every cloze on the single card', async () => {
    await studyNote('single', [{ ordinal: 1, key: 'all' }]);
    const card = await screen.findByTestId('study-card');
    expect(card.querySelectorAll('.cloze-hidden')).toHaveLength(2);
    expect(card).not.toHaveTextContent('Eins');
  });
});
