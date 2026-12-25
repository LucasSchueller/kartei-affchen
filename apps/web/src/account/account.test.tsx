import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { AccountProvider } from './AccountProvider';
import type { FetchLike } from './api';

const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const server = { registrationMode: 'invite', mail: true };

type Handler = (body: unknown) => Response | Promise<Response>;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  store.close();
  restore();
});

const accountsOn: Handler = () => json(200, { status: 'ok', accounts: true });

/** Stands in for the server: routes by "METHOD /path"; `null` means the network is gone. */
function fakeServer(routes: Record<string, Handler> | null) {
  const calls: { key: string; body: unknown }[] = [];
  const fetchFn: FetchLike = async (path, init) => {
    const key = `${init?.method ?? 'GET'} ${path}`;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    const handler = routes?.[key] ?? (key === 'GET /gesund' && routes ? accountsOn : undefined);
    if (!handler) throw new TypeError('network down');
    return handler(body);
  };
  return { fetchFn, calls };
}

async function renderAt(path: string, fetchFn: FetchLike) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AccountProvider fetchFn={fetchFn}>
            <AppRouter router={router} />
          </AccountProvider>
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
}

describe('sign in', () => {
  it('signs in, shows the name in the settings and keeps a display copy', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/sign-in': () => json(200, { user: mira }),
    });
    await renderAt('/anmelden', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-Mail-Adresse'), 'mira@example.test');
    await user.type(screen.getByLabelText('Passwort'), 'geheim123');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));

    expect(await screen.findByText('Angemeldet als Mira')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('kartei.account') ?? '{}')).toMatchObject({
      email: 'mira@example.test',
    });
  });

  it('shows the matching message for wrong credentials and for a lock with minutes', async () => {
    let attempt = 0;
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/sign-in': () =>
        ++attempt === 1
          ? json(401, { error: 'invalid_credentials' })
          : json(429, { error: 'locked', retryAfterSeconds: 840 }),
    });
    await renderAt('/anmelden', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-Mail-Adresse'), 'mira@example.test');
    await user.type(screen.getByLabelText('Passwort'), 'falsch');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'E-Mail-Adresse oder Passwort stimmen nicht.',
    );
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('etwa 14 Minuten'));
    expect(localStorage.getItem('kartei.account')).toBeNull();
  });

  it('says the server is not reachable instead of failing, and the app stays usable', async () => {
    localStorage.setItem('kartei.accountsKnown', '1'); // this server has offered accounts before
    const { fetchFn } = fakeServer(null);
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByText(/Anmelden ist gerade nicht möglich/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The rest of the settings and the navigation to the decks are untouched.
    expect(screen.getByRole('link', { name: 'Stapel' })).toBeInTheDocument();
    expect(screen.getByText('Lernvorlagen')).toBeInTheDocument();
  });

  it('offers no dead entry while the server has no accounts: no section, routes lead to settings', async () => {
    // Before K5 `/gesund` says accounts: false and /api/auth/me is never requested (it would 404).
    const { fetchFn, calls } = fakeServer({
      'GET /gesund': () => json(200, { status: 'ok', accounts: false }),
    });
    await renderAt('/anmelden', fetchFn);
    expect(await screen.findByRole('heading', { name: 'Einstellungen' })).toBeInTheDocument();
    expect(screen.queryByText(/Anmelden/)).not.toBeInTheDocument();
    expect(screen.queryByText(/nicht eingerichtet/)).not.toBeInTheDocument();
    expect(calls.map((c) => c.key)).toEqual(['GET /gesund']);
  });

  it('hides the entry too when the server is unreachable and never offered accounts', async () => {
    const { fetchFn } = fakeServer(null);
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByText('Lernvorlagen')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Anmelden/)).not.toBeInTheDocument();
  });
});

describe('account state', () => {
  it('keeps the last known account when offline and never signs out', async () => {
    localStorage.setItem(
      'kartei.account',
      JSON.stringify({ ...mira, checkedAt: '2026-12-01T10:00:00Z' }),
    );
    const { fetchFn } = fakeServer(null);
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByText('Angemeldet als Mira (offline)')).toBeInTheDocument();
    expect(localStorage.getItem('kartei.account')).not.toBeNull();
  });

  it('stays signed in while the server is in trouble or a Wi-Fi portal answers', async () => {
    const copy = JSON.stringify({ ...mira, checkedAt: '2026-01-01T00:00:00.000Z' });
    for (const [gesund, me] of [
      [() => json(503, { status: 'error' }), () => json(503, { error: 'unavailable' })],
      [accountsOn, () => new Response('<html>Anmeldung im WLAN</html>', { status: 200 })],
      [accountsOn, () => new Response('Not Found', { status: 404 })],
    ] as [Handler, Handler][]) {
      localStorage.setItem('kartei.account', copy);
      const { fetchFn } = fakeServer({ 'GET /gesund': gesund, 'GET /api/auth/me': me });
      await renderAt('/einstellungen', fetchFn);
      expect(await screen.findByText('Angemeldet als Mira (offline)')).toBeInTheDocument();
      expect(localStorage.getItem('kartei.account')).toBe(copy);
      cleanup();
    }
  });

  it('drops the display copy when the server says nobody is signed in', async () => {
    localStorage.setItem(
      'kartei.account',
      JSON.stringify({ ...mira, checkedAt: '2026-12-01T10:00:00Z' }),
    );
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
    });
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByRole('link', { name: /Anmelden/ })).toBeInTheDocument();
    expect(localStorage.getItem('kartei.account')).toBeNull();
  });

  it('removes the display copy from localStorage on sign-out', async () => {
    let signedIn = true;
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: signedIn ? mira : null, server }),
      'POST /api/auth/sign-out': () => {
        signedIn = false;
        return json(204);
      },
    });
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByText('Angemeldet als Mira')).toBeInTheDocument();
    expect(localStorage.getItem('kartei.account')).not.toBeNull();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Abmelden' }));
    expect(await screen.findByRole('link', { name: /Anmelden/ })).toBeInTheDocument();
    expect(localStorage.getItem('kartei.account')).toBeNull();
    expect(calls.some((c) => c.key === 'POST /api/auth/sign-out')).toBe(true);
  });
});

describe('invitation', () => {
  it('reads the token from the fragment, removes it from the address and registers', async () => {
    window.history.replaceState(null, '', '/einladung#t=tok123');
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/invitation/check': () =>
        json(200, { email: 'melli@example.test', expiresAt: '2026-12-12T00:00:00Z' }),
      'POST /api/auth/register': () => json(201, { user: { ...mira, name: 'Melli' } }),
    });
    await renderAt('/einladung', fetchFn);
    const user = userEvent.setup();
    expect(await screen.findByText(/melli@example.test/)).toBeInTheDocument();
    expect(window.location.hash).toBe('');

    await user.type(screen.getByLabelText('Name'), 'Melli');
    await user.type(screen.getByLabelText('Passwort'), 'sieben7!');
    await user.click(screen.getByRole('button', { name: 'Konto anlegen' }));

    expect(
      await screen.findByText(/in der installierten App|installierte App/i),
    ).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/auth/register')?.body).toEqual({
      token: 'tok123',
      name: 'Melli',
      password: 'sieben7!',
    });
  });

  it('rejects a too short password at the field before registering', async () => {
    window.history.replaceState(null, '', '/einladung#t=tok123');
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/invitation/check': () =>
        json(200, { email: 'melli@example.test', expiresAt: '2026-12-12T00:00:00Z' }),
    });
    await renderAt('/einladung', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name'), 'Melli');
    await user.type(screen.getByLabelText('Passwort'), '123456');
    await user.click(screen.getByRole('button', { name: 'Konto anlegen' }));
    expect(
      await screen.findByText('Das Passwort braucht mindestens 7 Zeichen.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/auth/register')).toBe(false);
  });

  it('offers another try when the check fails, because the token left the address bar', async () => {
    window.history.replaceState(null, '', '/einladung#t=geheim');
    let attempt = 0;
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/invitation/check': () =>
        ++attempt === 1
          ? json(503, { error: 'unavailable' })
          : json(200, { email: 'mira@example.test', expiresAt: '2027-01-01T00:00:00Z' }),
    });
    await renderAt('/einladung', fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText(/mira@example.test/)).toBeInTheDocument();
    expect(calls.filter((c) => c.key.endsWith('/check')).map((c) => c.body)).toEqual([
      { token: 'geheim' },
      { token: 'geheim' },
    ]);
  });

  it('explains an expired invitation', async () => {
    window.history.replaceState(null, '', '/einladung#t=alt');
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/invitation/check': () => json(410, { error: 'invitation_expired' }),
    });
    await renderAt('/einladung', fetchFn);
    expect(await screen.findByRole('alert')).toHaveTextContent('abgelaufen');
  });
});

describe('password', () => {
  it('rejects a too short password at the field before asking the server', async () => {
    window.history.replaceState(null, '', '/passwort-neu#t=reset9');
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
    });
    await renderAt('/passwort-neu', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Neues Passwort'), 'kurz');
    await user.click(screen.getByRole('button', { name: 'Passwort speichern' }));
    expect(
      await screen.findByText('Das Passwort braucht mindestens 7 Zeichen.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/auth/password/reset')).toBe(false);
  });

  it('requests a reset link and answers the same way for every address', async () => {
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/password/forgot': () => json(202),
    });
    await renderAt('/passwort-vergessen', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-Mail-Adresse'), 'jemand@example.test');
    await user.click(screen.getByRole('button', { name: 'Link anfordern' }));
    expect(
      await screen.findByText(/Falls es zu dieser Adresse ein Konto gibt/),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/auth/password/forgot')).toBe(true);
  });

  it('points to the inviter when the server cannot send mail', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: { ...server, mail: false } }),
    });
    await renderAt('/passwort-vergessen', fetchFn);
    expect(await screen.findByText(/die dich eingeladen hat/)).toBeInTheDocument();
  });

  it('sets a new password from the reset link', async () => {
    window.history.replaceState(null, '', '/passwort-neu#t=reset9');
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/password/reset': () => json(204),
    });
    await renderAt('/passwort-neu', fetchFn);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Neues Passwort'), 'neuespasswort');
    await user.click(screen.getByRole('button', { name: 'Passwort speichern' }));
    expect(await screen.findByText(/Dein Passwort ist geändert/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/auth/password/reset')?.body).toEqual({
      token: 'reset9',
      newPassword: 'neuespasswort',
    });
    expect(window.location.hash).toBe('');
  });
});
