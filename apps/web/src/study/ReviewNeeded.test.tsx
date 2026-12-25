import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { ReviewNeeded } from './ReviewNeeded';
import { addBasicNote } from './testUtils';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

describe('review mark in the study view', () => {
  it('clears only the review flag with "Geprüft"', async () => {
    restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
    const store = await openDexieStore();
    const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
    const { cards } = await addBasicNote(store, deck, 'Puls', 'tasten');
    const id = cards[0]!.id;
    await store.cards.update(id, { flags: ['other', 'review-needed'] });
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={store}>
          <ReviewNeeded cardId={id} />
        </StoreProvider>
      </I18nextProvider>,
    );
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Geprüft' }));
    await waitFor(() => expect(screen.queryByTestId('review-needed')).toBeNull());
    expect((await store.cards.get(id))?.flags).toEqual(['other']);
    store.close();
  });
});
