import { render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountContext, type AccountContextValue, type AccountState } from '../account/context';
import { initI18n } from '../i18n';
import { getMediaEnsure } from '../media/ensure';
import { StoreProvider } from '../store/StoreProvider';
import { SyncProvider } from './SyncProvider';
import { useSync } from './useSync';

let restore: () => void;
let store: KarteiStore;
let i18n: Awaited<ReturnType<typeof initI18n>>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  i18n = await initI18n();
  fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 426 })));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  store.close();
  restore();
});

const user = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };

function Probe() {
  const { engine, view } = useSync();
  return <p data-testid="probe">{engine ? (view?.status ?? 'none') : 'no-engine'}</p>;
}

function renderWith(state: AccountState, onUpdateRequired?: () => void) {
  const account = {
    state,
    refresh: () => Promise.resolve(),
  } as unknown as AccountContextValue;
  return render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <AccountContext.Provider value={account}>
          <SyncProvider {...(onUpdateRequired ? { onUpdateRequired } : {})}>
            <Probe />
          </SyncProvider>
        </AccountContext.Provider>
      </StoreProvider>
    </I18nextProvider>,
  );
}

describe('sync provider (ADR 0017 section 12)', () => {
  it('wires media sync: asks for persistent storage and registers ensure while signed in', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { storage: { persist } }));
    const { unmount } = renderWith({ status: 'signedIn', user } as AccountState);
    await waitFor(() => expect(persist).toHaveBeenCalled());
    expect(getMediaEnsure(store)).toBeDefined();
    unmount();
    expect(getMediaEnsure(store)).toBeUndefined();
  });

  it('does nothing while signed out: no engine, no request (offline first)', async () => {
    renderWith({ status: 'signedOut', server: null });
    expect(screen.getByTestId('probe')).toHaveTextContent('no-engine');
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing while the account state is unknown', async () => {
    renderWith({ status: 'unknown' });
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('syncs on start when signed in and asks for an update on 426', async () => {
    const onUpdateRequired = vi.fn();
    renderWith(
      { status: 'signedIn', user, checkedAt: new Date().toISOString(), offline: false },
      onUpdateRequired,
    );
    await waitFor(() => expect(onUpdateRequired).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/sync/hello');
    expect(init.headers).toMatchObject({ 'X-Sync-Protocol': '1' });
    expect(screen.getByTestId('probe')).toHaveTextContent('updateRequired');
  });
});
