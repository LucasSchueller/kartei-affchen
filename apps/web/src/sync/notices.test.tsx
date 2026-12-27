import { render, screen, waitFor } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import type { SyncEngine, SyncOutcome, SyncStatusView } from '@kartei/sync-client';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { AccountMismatchNotice } from './AccountMismatchNotice';
import { SyncContext } from './context';
import { DataLossNotice } from './DataLossNotice';
import { SyncAlerts } from './SyncAlerts';
import { SyncSection } from './SyncSection';

const ok: SyncOutcome = { kind: 'ok', pushed: 0, pulled: 0, stuck: 0, recomputeFailures: 0 };

type Calls = Record<
  'restoreServerFromDevice' | 'ignoreDataLoss' | 'adoptIntoCurrentAccount' | 'syncNow',
  Mock
>;

/** Engine stand-in; `calls` holds the spies so assertions never touch unbound methods. */
function fakeEngine(over: Partial<Calls> = {}): SyncEngine & { calls: Calls } {
  const calls: Calls = {
    restoreServerFromDevice: vi.fn(() => Promise.resolve(ok)),
    ignoreDataLoss: vi.fn(() => Promise.resolve(ok)),
    adoptIntoCurrentAccount: vi.fn(() => Promise.resolve(ok)),
    syncNow: vi.fn(() => Promise.resolve(ok)),
    ...over,
  };
  return { ...calls, calls } as unknown as SyncEngine & { calls: Calls };
}

const view = (over: Partial<SyncStatusView> = {}): SyncStatusView => ({
  status: 'idle',
  pending: 0,
  lastSuccessAt: null,
  lastError: null,
  lastErrorKind: null,
  refused: 0,
  failures: 0,
  nextRetryAt: null,
  stuck: 0,
  ...over,
});

let restore: () => void;
let store: KarteiStore;
let i18n: Awaited<ReturnType<typeof initI18n>>;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  i18n = await initI18n();
});
afterEach(() => {
  store.close();
  restore();
});

const wrap = (ui: React.ReactNode) => (
  <I18nextProvider i18n={i18n}>
    <StoreProvider store={store}>{ui}</StoreProvider>
  </I18nextProvider>
);

describe('data loss notice (ADR 0017 section 9)', () => {
  it('restores the server from this device on request', async () => {
    const engine = fakeEngine();
    render(wrap(<DataLossNotice engine={engine} />));
    await userEvent.click(
      screen.getByRole('button', { name: 'Server aus diesem Gerät wiederherstellen' }),
    );
    expect(engine.calls.restoreServerFromDevice).toHaveBeenCalledTimes(1);
    expect(engine.calls.ignoreDataLoss).not.toHaveBeenCalled();
  });

  it('ignores only on the explicit choice and reports a failure', async () => {
    const engine = fakeEngine({
      ignoreDataLoss: vi.fn(() => Promise.resolve({ kind: 'error', message: 'x', retryInMs: 1 })),
    });
    render(wrap(<DataLossNotice engine={engine} />));
    expect(engine.calls.ignoreDataLoss).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Ignorieren' }));
    expect(engine.calls.ignoreDataLoss).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('account mismatch notice (ADR 0017 section 10)', () => {
  const blob = new Blob(['x']);
  const runExport = vi.fn(() => Promise.resolve({ blob, counts: {} as never }));
  const shareEnv = (download = vi.fn()) => ({ prefersShare: false, download });

  it('clears local data only after the backup left the app', async () => {
    const wipeLocal = vi.fn(() => Promise.resolve());
    const download = vi.fn();
    render(
      wrap(
        <AccountMismatchNotice
          engine={fakeEngine()}
          runExport={runExport}
          shareEnv={shareEnv(download)}
          wipeLocal={wipeLocal}
        />,
      ),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Exportieren und lokale Daten löschen' }),
    );
    await waitFor(() => expect(wipeLocal).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('keeps local data when the backup was not saved', async () => {
    const wipeLocal = vi.fn(() => Promise.resolve());
    const env = {
      prefersShare: true,
      canShare: () => true,
      share: () => Promise.reject(new DOMException('cancelled', 'AbortError')),
      download: vi.fn(),
    };
    render(
      wrap(
        <AccountMismatchNotice
          engine={fakeEngine()}
          runExport={runExport}
          shareEnv={env}
          wipeLocal={wipeLocal}
        />,
      ),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Exportieren und lokale Daten löschen' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('nichts gelöscht');
    expect(wipeLocal).not.toHaveBeenCalled();
  });

  it('keeps local data when the export fails', async () => {
    const wipeLocal = vi.fn(() => Promise.resolve());
    render(
      wrap(
        <AccountMismatchNotice
          engine={fakeEngine()}
          runExport={() => Promise.reject(new Error('boom'))}
          shareEnv={shareEnv()}
          wipeLocal={wipeLocal}
        />,
      ),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Exportieren und lokale Daten löschen' }),
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(wipeLocal).not.toHaveBeenCalled();
  });

  it('refuses to adopt into an account that already has data', async () => {
    const engine = fakeEngine({
      adoptIntoCurrentAccount: vi.fn(() => Promise.resolve({ kind: 'accountNotEmpty' })),
    });
    render(wrap(<AccountMismatchNotice engine={engine} />));
    await userEvent.click(
      screen.getByRole('button', { name: 'Lokale Daten in dieses Konto übernehmen' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('schon Daten');
  });
});

describe('alerts and settings section', () => {
  it('shows the notice for the status and nothing for a signed-out device', () => {
    const engine = fakeEngine();
    const { rerender } = render(
      wrap(
        <SyncContext.Provider value={{ engine, view: view({ status: 'dataLoss' }) }}>
          <SyncAlerts />
        </SyncContext.Provider>,
      ),
    );
    expect(screen.getByTestId('sync-data-loss')).toBeInTheDocument();
    rerender(
      wrap(
        <SyncContext.Provider value={{ engine: null, view: null }}>
          <SyncAlerts />
          <SyncSection />
        </SyncContext.Provider>,
      ),
    );
    expect(screen.queryByTestId('sync-data-loss')).toBeNull();
    expect(screen.queryByTestId('sync-section')).toBeNull();
  });

  it('shows pending changes and syncs on request', async () => {
    const engine = fakeEngine();
    render(
      wrap(
        <SyncContext.Provider
          value={{
            engine,
            view: view({ pending: 3, failures: 1, lastError: 'network error' }),
          }}
        >
          <SyncSection />
        </SyncContext.Provider>,
      ),
    );
    expect(screen.getByText('3 Änderungen warten auf den Abgleich.')).toBeInTheDocument();
    expect(screen.getByText('Noch nicht abgeglichen.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Jetzt abgleichen' }));
    expect(engine.calls.syncNow).toHaveBeenCalledTimes(1);
  });

  it('names notes that are too big for the sync, and not twice as refused entries', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Stapel' });
    const input = {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      tags: [],
      tier: 'kern' as const,
      sources: [],
    };
    const back = 'x'.repeat(1_100_000);
    await store.notes.create({ ...input, fields: { front: 'Riesig', back, reverse: false } }, []);
    await store.notes.create(
      { ...input, fields: { front: 'Klein', back: 'b', reverse: false } },
      [],
    );
    const root = createRootRoute({
      component: () => (
        <SyncContext.Provider value={{ engine: fakeEngine(), view: view({ refused: 1 }) }}>
          <SyncSection />
        </SyncContext.Provider>
      ),
    });
    const router = createRouter({ routeTree: root, history: createMemoryHistory() });
    render(wrap(<RouterProvider router={router as never} />));
    const notice = await screen.findByTestId('sync-oversized');
    expect(notice).toHaveTextContent('Eine Notiz ist mit über 1 MB zu groß');
    expect(screen.getByRole('link', { name: 'Riesig' })).toBeInTheDocument();
    expect(screen.queryByText(/Klein/)).toBeNull();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
  });
});
