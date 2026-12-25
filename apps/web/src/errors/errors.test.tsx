import { useState } from 'react';
import { act, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import {
  Outlet,
  RouterProvider,
  useRouterState,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { KarteiError, type KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from '../study/testUtils';
import { ErrorBoundary } from './ErrorBoundary';
import { backgroundError } from './backgroundError';
import { showStartupError } from './startupError';
import { describeWorkerError } from './workerError';
import { withBoundary } from './withBoundary';
import { installGlobalHandlers } from './globalHandlers';
import { createLogMirror } from './idbLog';
import { logger, ring } from './logger';
import { createReport } from './report';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let idb: IDBFactory;
beforeEach(() => {
  idb = new IDBFactory();
  restore = useIndexedDbGlobals(idb, IDBKeyRange);
  ring.clear();
});
afterEach(() => restore());

async function withI18n(ui: React.ReactNode) {
  const i18n = await initI18n();
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe('ErrorBoundary', () => {
  it('shows a message for the error code and recovers with "try again"', async () => {
    let broken = true;
    function Child() {
      if (broken) throw new KarteiError('storage_quota', 'full');
      return <p>{'alles gut'}</p>;
    }
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withI18n(
      <ErrorBoundary scope="test">
        <Child />
      </ErrorBoundary>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Der Speicher ist voll');
    broken = false;
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('alles gut')).toBeInTheDocument();
    expect(
      ring.entries().some((e) => e.msg === 'render error' && e.fields['area'] === 'test'),
    ).toBe(true);
  });

  it('keeps the navigation alive when one area fails and offers the report', async () => {
    function Bad(): never {
      throw new Error('boom');
    }
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withI18n(
      <>
        <nav>{'Navigation'}</nav>
        <ErrorBoundary scope="study">
          <Bad />
        </ErrorBoundary>
      </>,
    );
    expect(screen.getByText('Navigation')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Fehlerbericht ansehen' }));
    const report = await screen.findByTestId('error-report');
    expect(report).toHaveTextContent('kartei-fehlerbericht');
    expect(screen.getByRole('button', { name: 'Kopieren' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Herunterladen' })).toBeInTheDocument();
  });
});

describe('error report', () => {
  it('contains no card content, even if it was logged under a content key', async () => {
    logger.info('card shown', { front: 'GEHEIMER-TEXT', cardId: 'c-1', answerCount: 2 });
    logger.error('failed', { err: new Error('x'), back: 'GEHEIMER-TEXT', note: 'GEHEIMER-TEXT' });
    const report = await createReport(new KarteiError('storage_quota', 'full'));
    const text = JSON.stringify(report);
    expect(text).not.toContain('GEHEIMER-TEXT');
    expect(text).toContain('c-1');
    expect(text).toContain('storage_quota');
    expect(report.env.appVersion).toBeTruthy();
  });
});

describe('global handlers', () => {
  it('logs uncaught errors and unhandled rejections', () => {
    const off = installGlobalHandlers(window);
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('kaputt') }));
    const rejection = Object.assign(new Event('unhandledrejection'), {
      reason: new KarteiError('network', 'offline'),
    });
    window.dispatchEvent(rejection);
    off();
    const msgs = ring.entries().map((e) => e.msg);
    expect(msgs).toContain('uncaught error');
    expect(msgs).toContain('unhandled rejection');
    expect(ring.entries().at(-1)?.fields['code']).toBe('network');
  });
});

describe('failures nobody shows', () => {
  beforeEach(() => backgroundError.dismiss());
  const reject = (reason: unknown) =>
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));

  it('hints at a background failure once, but not at a cancelled request', async () => {
    const uninstall = installGlobalHandlers();
    try {
      await withI18n(<App />);
      act(() => void reject(new DOMException('x', 'AbortError')));
      expect(screen.queryByText(/Im Hintergrund/)).toBeNull();
      act(() => void reject(new Error('boom')));
      expect(screen.getByText(/Im Hintergrund/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Schließen' }));
      expect(screen.queryByText(/Im Hintergrund/)).toBeNull();
    } finally {
      uninstall();
    }
  });

  it('shows a message instead of a white page when the app cannot start', () => {
    const box = document.createElement('div');
    showStartupError(box);
    expect(box).toHaveTextContent('Die App konnte nicht starten');
    expect(box.querySelector('button')).toHaveTextContent('Neu laden');
  });

  it('a worker reports class and frames of the cause, never the message', () => {
    const cause = new RangeError('Karteninhalt: geheim');
    const detail = describeWorkerError(new KarteiError('unknown', 'wrapped', { cause }));
    expect(detail.name).toBe('RangeError');
    expect(detail.frames).toMatch(/errors\.test/);
    expect(detail.frames).not.toContain('Karteninhalt');
  });
});

describe('log mirror', () => {
  it('mirrors into the logs table, trims to the capacity and survives a restart', async () => {
    const store = await openDexieStore();
    const mirror = createLogMirror({ idb, capacity: 20 });
    const entry = (i: number) => ({
      t: new Date(1_700_000_000_000 + i).toISOString(),
      level: 'info' as const,
      scope: 'web',
      msg: `entry ${String(i)}`,
      fields: {},
    });
    await mirror.attach([entry(0), entry(1)]);
    for (let i = 2; i < 130; i++) mirror.write(entry(i));
    const stored = await mirror.readAll();
    expect(stored.length).toBeLessThanOrEqual(20 + 50);
    expect(stored.at(-1)?.msg).toBe('entry 129');
    expect(mirror.dbVersion()).toBe(5);
    store.close();

    const store2 = await openDexieStore();
    const again = createLogMirror({ idb, capacity: 20 });
    await again.attach([]);
    const after = await again.readAll();
    expect(after).toHaveLength(20);
    expect(after.at(-1)?.msg).toBe('entry 129');
    expect(again.failures()).toBe(0);
    store2.close();
  });

  it('does not create a missing database', async () => {
    const mirror = createLogMirror({ idb });
    await mirror.attach([]);
    mirror.write({ t: new Date().toISOString(), level: 'info', scope: 'w', msg: 'm', fields: {} });
    expect(await mirror.readAll()).toEqual([]);
    expect((await idb.databases()).length).toBe(0);
  });
});

describe('fatal database events', () => {
  it('shows a hint when another tab upgrades the database (version_change)', async () => {
    function Host() {
      const [fatal, setFatal] = useState<KarteiError | null>(null);
      return (
        <App fatal={fatal}>
          <StoreProvider onFatal={setFatal}>
            <p>{'offen'}</p>
          </StoreProvider>
        </App>
      );
    }
    await withI18n(<Host />);
    expect(await screen.findByText('offen')).toBeInTheDocument();
    const upgrade = idb.open('kartei-affchen', 1000);
    await new Promise<void>((resolve, reject) => {
      upgrade.onsuccess = () => {
        upgrade.result.close();
        resolve();
      };
      upgrade.onerror = () => reject(new Error('upgrade failed'));
    });
    expect(await screen.findByText('Die Datenbank wurde aktualisiert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Neu laden' })).toBeInTheDocument();
    expect(ring.entries().some((e) => e.msg === 'database event')).toBe(true);
  });

  it('shows the hint for a blocked upgrade via App', async () => {
    await withI18n(<App fatal={new KarteiError('blocked', 'blocked')} />);
    expect(screen.getByText('Ein anderer Tab blockiert die Aktualisierung')).toBeInTheDocument();
  });
});

describe('quota error while saving a rating', () => {
  it('loses nothing, shows the message and saves on retry', async () => {
    const real: KarteiStore = await openDexieStore();
    let failNext = true;
    const store: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: (...args) => {
          if (failNext) {
            failNext = false;
            return Promise.reject(new KarteiError('storage_quota', 'full'));
          }
          return real.reviews.record(...args);
        },
      },
    };
    const preset = await real.presets.create({ name: 'Vier', settings: { ratingScheme: 'four' } });
    const deck = await real.decks.create({ parentId: null, name: 'Test', color: '#1d4ed8' });
    await real.decks.update(deck.id, { presetId: preset.id });
    const { cards } = await addBasicNote(real, deck, 'Frage?', 'Antwort');
    const card = cards[0];
    if (!card) throw new Error('card missing');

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
    await user.click(await screen.findByRole('button', { name: 'Aufdecken' }));
    await user.click(await screen.findByRole('button', { name: /Gut/ }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Der Speicher ist voll');
    // the card stays, nothing was written
    expect(screen.getByTestId('study-card')).toHaveTextContent('Frage?');
    expect(await real.reviews.listByCard(card.id)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await waitFor(async () => expect(await real.reviews.listByCard(card.id)).toHaveLength(1));
    expect(ring.entries().some((e) => e.msg === 'rating not saved')).toBe(true);
    real.close();
  });
});

describe('boundary per route', () => {
  it('resets when the route changes (/study/A to /study/B)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Page() {
      const id = useRouterState({ select: (st) => st.location.pathname.split('/').at(-1) });
      if (id === 'A') throw new Error('broken A');
      return <p>{`Seite ${String(id)}`}</p>;
    }
    const root = createRootRoute({ component: Outlet });
    const route = createRoute({
      getParentRoute: () => root,
      path: '/study/$deckId',
      component: withBoundary('study', Page),
    });
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ['/study/A'] }),
    });
    await withI18n(<RouterProvider router={router} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Etwas ist schiefgelaufen');
    await router.navigate({ href: '/study/B' });
    expect(await screen.findByText('Seite B')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  }, 20000);
});

describe('log mirror while opening', () => {
  it('keeps entries written during the open and flushes them in order', async () => {
    const store = await openDexieStore();
    const mirror = createLogMirror({ idb, capacity: 50 });
    const e = (i: number) => ({
      t: new Date(1_700_000_000_000 + i).toISOString(),
      level: 'info' as const,
      scope: 'web',
      msg: `e${String(i)}`,
      fields: {},
    });
    const attaching = mirror.attach([e(0)]);
    mirror.write(e(1));
    mirror.write(e(2));
    await attaching;
    expect((await mirror.readAll()).map((x) => x.msg)).toEqual(['e0', 'e1', 'e2']);
    store.close();
  });
});
