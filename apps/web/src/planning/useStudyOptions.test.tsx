import { renderHook, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { useStudyOptions } from './useStudyOptions';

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

describe('useStudyOptions', () => {
  it('keeps the same options object when the language changes mid-session', async () => {
    const i18n = await initI18n();
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
    );
    const { result } = renderHook(() => useStudyOptions(store, deck.id, undefined), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    const first = result.current;
    await act(async () => {
      await i18n.changeLanguage(i18n.language === 'en' ? 'de' : 'en');
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current).toBe(first);
    await act(async () => {
      await i18n.changeLanguage('de');
    });
  });
});
