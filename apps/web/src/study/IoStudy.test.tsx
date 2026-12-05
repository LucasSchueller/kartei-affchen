import { configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { imageOcclusionType } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';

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

describe('image occlusion in the study session', () => {
  it('writes the marked fields into the log of the rating', async () => {
    const preset = await store.presets.create({
      name: 'Alle',
      settings: { selection: 'all', order: 'fixed' },
    });
    const deck = await store.decks.create({ parentId: null, name: 'Bilder' });
    await store.decks.update(deck.id, { presetId: preset.id });
    const fields = {
      image: { mediaId: 'missing-image', width: 100, height: 100 },
      mode: 'explore' as const,
      masks: [
        { id: 'a', shape: 'rect' as const, x: 0, y: 0, w: 0.4, h: 0.4, answer: 'Herz' },
        { id: 'b', shape: 'rect' as const, x: 0.5, y: 0.5, w: 0.4, h: 0.4, answer: 'Lunge' },
      ],
    };
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'image-occlusion',
        typeVersion: 1,
        fields,
        tags: [],
        tier: 'kern',
        sources: [],
      },
      imageOcclusionType.generateCards(fields),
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
    const user = userEvent.setup();
    // The image is not in the store: the fields are still usable as a list.
    await user.click(await screen.findByRole('button', { name: 'Feld 1, verdeckt' }));
    await user.click(screen.getByRole('button', { name: 'Herz' }));
    await user.click(screen.getByRole('button', { name: 'Alle aufdecken' }));
    // Two buttons by default; the marked field recommends "not known".
    const fail = await screen.findByRole('button', { name: /^Nicht gewusst/ });
    expect(fail).toHaveClass('ka-rate--recommended');
    await user.click(fail);
    await waitFor(async () => expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1));
    const log = (await store.reviews.listByCard(cards[0]!.id))[0]!;
    expect(log.failedSubItems).toEqual(['a']);
    expect(log.rating).toBe(1);
  });
});
