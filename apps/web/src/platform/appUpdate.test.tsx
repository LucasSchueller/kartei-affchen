import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ErrorBoundary } from '../errors/ErrorBoundary';
import { renderFailure } from '../errors/renderFailure';
import { initI18n } from '../i18n';
import { beginStudy } from '../offline/studyGate';
import { setupPwa } from '../pwa';
import type { AppUpdateState } from './appUpdate';
import { SETTLED_MS, watchStart } from './trial';

vi.mock('./shell', () => ({ IS_APP: true, SERVER_URL: 'https://k.example' }));
vi.mock('virtual:pwa-register', () => ({ registerSW: () => () => Promise.resolve() }));

const native = vi.hoisted(() => {
  const current: AppUpdateState = { waiting: null, needsApp: null };
  return {
    current,
    present: true,
    changed: null as ((s: AppUpdateState) => void) | null,
    apply: vi.fn(() => Promise.resolve()),
    ready: vi.fn(() => Promise.resolve()),
    failed: vi.fn(() => Promise.resolve()),
    check: vi.fn(() => Promise.resolve()),
  };
});
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: () => native.present },
  registerPlugin: () => ({
    state: () => Promise.resolve(native.current),
    addListener: (_event: string, listener: (s: AppUpdateState) => void) => {
      native.changed = listener;
      return Promise.resolve({ remove: () => Promise.resolve() });
    },
    apply: native.apply,
    ready: native.ready,
    failed: native.failed,
    check: native.check,
  }),
}));

const reload = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  native.present = true;
  native.current = { waiting: null, needsApp: null };
  native.changed = null;
  vi.stubGlobal('location', { reload });
});

describe('new versions in the packaged app', () => {
  it('reports a version that was downloaded earlier and one that arrives while running', async () => {
    const onReady = vi.fn();
    setupPwa(onReady);
    await waitFor(() => expect(native.changed).not.toBeNull());
    expect(onReady).not.toHaveBeenCalled();
    native.changed?.({ waiting: '0.9.0', needsApp: null });
    expect(onReady).toHaveBeenCalledTimes(1);

    native.current = { waiting: '0.9.0', needsApp: null };
    const later = vi.fn();
    setupPwa(later);
    await waitFor(() => expect(later).toHaveBeenCalled());
  });

  it('switches natively when a version waits, else only loads the page again', async () => {
    const pwa = setupPwa(() => undefined);
    pwa.reload();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(native.apply).not.toHaveBeenCalled();

    native.current = { waiting: '0.9.0', needsApp: null };
    pwa.reload();
    await waitFor(() => expect(native.apply).toHaveBeenCalledTimes(1));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('looks for a version when the server refuses this one', async () => {
    setupPwa(() => undefined).checkForUpdate();
    await waitFor(() => expect(native.check).toHaveBeenCalledTimes(1));
  });

  it('does without the native part (iOS)', async () => {
    native.present = false;
    const pwa = setupPwa(() => undefined);
    pwa.checkForUpdate();
    pwa.reload();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(native.check).not.toHaveBeenCalled();
  });
});

describe('a new version on trial', () => {
  const Broken = () => {
    throw new Error('page broken');
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderFailure.reset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('counts as working once it stood a moment, an error later on does not matter', () => {
    const stop = watchStart();
    vi.advanceTimersByTime(SETTLED_MS - 1);
    expect(native.ready).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    renderFailure.report();
    expect(native.ready).toHaveBeenCalledTimes(1);
    expect(native.failed).not.toHaveBeenCalled();
    stop();
  });

  it('is given up when one page fails, although the rest of the app stays up', async () => {
    const i18n = await initI18n();
    const stop = watchStart();
    render(
      <I18nextProvider i18n={i18n}>
        <ErrorBoundary scope="decks">
          <Broken />
        </ErrorBoundary>
      </I18nextProvider>,
    );
    vi.advanceTimersByTime(SETTLED_MS * 2);
    expect(native.failed).toHaveBeenCalledTimes(1);
    expect(native.ready).not.toHaveBeenCalled();
    stop();
  });

  it('is given up when the page failed before the database was open', () => {
    renderFailure.report();
    watchStart()();
    expect(native.failed).toHaveBeenCalledTimes(1);
  });
});

describe('hint for a new APK', () => {
  it('waits for the end of a study session and stays closed for that version', async () => {
    const i18n = await initI18n();
    const app = (version: string) => (
      <I18nextProvider i18n={i18n}>
        <App needsApp={version} />
      </I18nextProvider>
    );
    const end = beginStudy();
    const { rerender } = render(app('0.9.0'));
    expect(screen.queryByText(/App-Datei/)).toBeNull();
    act(() => end());
    expect(screen.getByText(/0\.9\.0.*App-Datei/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Später' }));
    expect(screen.queryByText(/App-Datei/)).toBeNull();
    rerender(app('0.10.0'));
    expect(screen.getByText(/0\.10\.0.*App-Datei/)).toBeInTheDocument();
  });
});
