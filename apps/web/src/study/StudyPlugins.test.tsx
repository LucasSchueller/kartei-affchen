import { useEffect } from 'react';
import { configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { builtinCardTypes } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { overrideView, viewFor } from '../card-types/registry';
import type { CardTypeView, ReviewProps } from '../card-types/types';
import { addBasicNote } from './testUtils';

configure({ asyncUtilTimeout: 5000 });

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

async function renderAt(path: string) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  return render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
}

async function allCardsDeck() {
  const preset = await store.presets.create({
    name: 'Alle',
    settings: { selection: 'all', order: 'fixed' },
  });
  const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, { presetId: preset.id });
  return deck;
}

/** Review view that reveals on the primary action and reports a suggestion, a response and marks. */
function DummyReview({
  revealSignal,
  onReveal,
  onFailedSubItemsChange,
  revealed,
}: ReviewProps<unknown>) {
  useEffect(() => {
    if (revealSignal === 0) return;
    onFailedSubItemsChange?.(['m1', 'm2']);
    onReveal({ suggested: 'fail', response: { selected: ['a'] } });
  }, [revealSignal, onReveal, onFailedSubItemsChange]);
  return <p data-testid="dummy">{`signal ${revealSignal} ${revealed ? 'open' : 'closed'}`}</p>;
}

const dummyView: CardTypeView<unknown> = {
  Editor: () => null,
  Review: DummyReview,
  revealLabelKey: 'study.rating.recommended',
};

describe('study view over plugins', () => {
  it('shows a notice for an unknown type and the session stays rateable', async () => {
    const deck = await allCardsDeck();
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'does-not-exist',
        typeVersion: 1,
        fields: {},
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'q' }],
    );
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kartentyp');
    await user.keyboard(' ');
    await user.click(await screen.findByRole('button', { name: /^Gut/ }));
    expect(await screen.findByText('Geschafft!')).toBeInTheDocument();
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
  });

  it('shows a notice for invalid fields instead of failing', async () => {
    const deck = await allCardsDeck();
    await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 42 },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kartentyp');
  });

  it('gives a custom Review the reveal signal and logs its details', async () => {
    const undo = overrideView('basic', dummyView);
    try {
      const deck = await allCardsDeck();
      const { cards } = await addBasicNote(store, deck, 'F', 'B');
      await renderAt(`/study/${deck.id}`);
      const user = userEvent.setup();
      expect(await screen.findByTestId('dummy')).toHaveTextContent('signal 0 closed');
      // The label of the primary action comes from the view.
      expect(screen.getByRole('button', { name: 'Empfohlen' })).toBeInTheDocument();
      await user.keyboard(' ');
      await waitFor(() => expect(screen.getByTestId('dummy')).toHaveTextContent('signal 1 open'));

      // The suggestion "fail" highlights the grade 1 button; Enter rates it.
      const again = await screen.findByRole('button', { name: /^Nochmal/ });
      expect(again).toHaveClass('ka-rate--recommended');
      expect(screen.getByRole('button', { name: /^Gut/ })).not.toHaveClass('ka-rate--recommended');
      await user.keyboard('{Enter}');

      await waitFor(async () =>
        expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1),
      );
      const log = (await store.reviews.listByCard(cards[0]!.id))[0]!;
      expect(log.rating).toBe(1);
      expect(log.failedSubItems).toEqual(['m1', 'm2']);
      expect(log.response).toEqual({ selected: ['a'] });
    } finally {
      undo();
    }
  });

  it('shows extra info, evidence and tier only after revealing', async () => {
    const deck = await allCardsDeck();
    const source = await store.sources.create({ short: 'NS', title: 'Notfallsanitäter' });
    await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Vorne', back: 'Hinten', reverse: false },
        tags: [],
        tier: 'vertiefung',
        sources: [
          { sourceId: source.id, page: '529' },
          { sourceId: '01900000-0000-7000-8000-000000000000', page: '3' },
        ],
        extra: 'Zusatz **wichtig**',
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Vorne')).toBeInTheDocument();
    expect(screen.queryByTestId('study-extras')).not.toBeInTheDocument();
    expect(screen.queryByText('Vertiefung')).not.toBeInTheDocument();
    await user.keyboard(' ');
    const extras = await screen.findByTestId('study-extras');
    expect(extras).toHaveTextContent('Zusatz wichtig');
    expect(extras).toHaveTextContent('Vertiefung');
    await waitFor(() =>
      expect(screen.getByTestId('study-evidence')).toHaveTextContent(
        'NS S. 529 · Quelle entfernt, S. 3',
      ),
    );
  });

  it('shows no extras area for a plain core note', async () => {
    const deck = await allCardsDeck();
    await addBasicNote(store, deck, 'Vorne', 'Hinten');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await screen.findByText('Vorne');
    await user.keyboard(' ');
    await screen.findByTestId('study-back');
    expect(screen.queryByTestId('study-extras')).not.toBeInTheDocument();
  });
});

describe('card type views', () => {
  /** Types whose view arrives with C12 to C15; the list shrinks with them. */
  const EXPECTED_WITHOUT_VIEW = new Set(['cloze', 'choice', 'image-occlusion']);

  it('has a view for every built-in definition except the expected ones', () => {
    const missing = builtinCardTypes()
      .map((def) => def.id)
      .filter((id) => !viewFor(id));
    expect(missing.filter((id) => !EXPECTED_WITHOUT_VIEW.has(id))).toEqual([]);
  });
});
