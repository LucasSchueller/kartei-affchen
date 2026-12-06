import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { clearLegalCache } from '../legal/LegalPage';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { AccountProvider } from './AccountProvider';
import type { FetchLike, SessionDevice } from './api';
import { localDataHooks } from './localData';

const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const lucas = { id: 'u2', email: 'lucas@example.test', name: 'Lucas', isAdmin: true };
const server = { registrationMode: 'invite', mail: false };

type Handler = (body: unknown) => Response | Promise<Response>;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

let factory: IDBFactory;
let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  factory = new IDBFactory();
  restore = useIndexedDbGlobals(factory, IDBKeyRange);
  vi.stubGlobal('indexedDB', factory);
  store = await openDexieStore();
  localStorage.clear();
  clearLegalCache();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  store.close();
  restore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Stands in for the server; unknown routes behave like an unreachable network. */
function fakeServer(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown }[] = [];
  const fetchFn: FetchLike = async (path, init) => {
    const key = `${init?.method ?? 'GET'} ${path}`;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    const handler =
      routes[key] ?? (key === 'GET /gesund' ? () => json(200, { accounts: true }) : undefined);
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
  return router;
}

const session = (
  id: string,
  current: boolean,
  device: SessionDevice = { browser: 'Safari', system: 'iPhone' },
) => ({
  id,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastActiveAt: '2026-12-05T10:00:00.000Z',
  expiresAt: '2027-02-01T10:00:00.000Z',
  device,
  current,
});

describe('devices', () => {
  it('lists devices, revokes another one, and "all" signs out while local data stays', async () => {
    await store.decks.create({ parentId: null, name: 'Anatomie' });
    let sessions = [session('s1', true), session('s2', false, { browser: null, system: null })];
    let signedIn = true;
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: signedIn ? mira : null, server }),
      'GET /api/auth/sessions': () => json(200, { sessions }),
      'DELETE /api/auth/sessions/s2': () => {
        sessions = sessions.filter((s) => s.id !== 's2');
        return json(204);
      },
      'POST /api/auth/sessions/revoke-all': () => {
        signedIn = false;
        return json(204);
      },
      'POST /api/auth/sign-out': () => json(401, { error: 'unauthorized' }),
    });
    await renderAt('/konto', fetchFn);
    const user = userEvent.setup();

    expect(await screen.findByText('Safari auf iPhone')).toBeInTheDocument();
    expect(screen.getByText('Dieses Gerät')).toBeInTheDocument();
    expect(screen.getByText('Unbekanntes Gerät')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Abmelden: Unbekanntes Gerät/ }));
    await waitFor(() => expect(screen.queryByText('Unbekanntes Gerät')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Auf allen Geräten abmelden' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /api/auth/sessions/revoke-all')).toBe(true),
    );
    expect(calls.find((c) => c.key === 'POST /api/auth/sessions/revoke-all')?.body).toEqual({
      includeCurrent: true,
    });
    // signed out: back at the settings, the decks on this device are untouched
    expect(await screen.findByRole('heading', { name: 'Einstellungen' })).toBeInTheDocument();
    expect(localStorage.getItem('kartei.account')).toBeNull();
    expect((await store.decks.list()).map((d) => d.name)).toEqual(['Anatomie']);
  });
});

describe('delete account', () => {
  async function openDialog(handler: Handler) {
    await store.decks.create({ parentId: null, name: 'Anatomie' });
    const reload = vi.spyOn(localDataHooks, 'reload').mockImplementation(() => undefined);
    let signedIn = true;
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: signedIn ? mira : null, server }),
      'GET /api/auth/sessions': () => json(200, { sessions: [session('s1', true)] }),
      'POST /api/auth/delete-account': (body) => {
        const res = handler(body);
        if (res instanceof Response && res.status === 204) signedIn = false;
        return res;
      },
      'POST /api/auth/sign-out': () => json(401, { error: 'unauthorized' }),
    });
    await renderAt('/konto', fetchFn);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Konto löschen' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByLabelText('Auch hier löschen')).not.toBeChecked();
    const submit = within(dialog).getByRole('button', { name: 'Konto endgültig löschen' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Passwort zur Bestätigung'), 'geheim123');
    await user.type(within(dialog).getByLabelText(/Tippe/), 'löschen');
    expect(submit).toBeEnabled();
    return { user, dialog, submit, reload, calls };
  }

  const localDecks = async () => {
    const reopened = await openDexieStore();
    const names = (await reopened.decks.list()).map((d) => d.name);
    reopened.close();
    return names;
  };

  it('keeps the local decks by default', async () => {
    const { user, submit, reload, calls } = await openDialog(() => json(204));
    await user.click(submit);
    await waitFor(() => expect(localStorage.getItem('kartei.account')).toBeNull());
    expect(calls.find((c) => c.key === 'POST /api/auth/delete-account')?.body).toEqual({
      password: 'geheim123',
    });
    expect(await screen.findByText(/Die Daten auf diesem Gerät sind erhalten/)).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    expect((await store.decks.list()).map((d) => d.name)).toEqual(['Anatomie']);
  });

  it('deletes the local database too when "Auch hier löschen" is ticked', async () => {
    const { user, dialog, submit, reload } = await openDialog(() => json(204));
    await user.click(within(dialog).getByLabelText('Auch hier löschen'));
    await user.click(submit);
    expect(await screen.findByText(/alle Daten auf diesem Gerät sind gelöscht/)).toBeVisible();
    expect(await localDecks()).toEqual([]);
    expect(localStorage.getItem('kartei.accountsKnown')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Neu starten' }));
    expect(reload).toHaveBeenCalled();
  });

  /** An IndexedDB whose delete can be steered: fires the given events one after another. */
  function scriptedFactory(script: (request: IDBOpenDBRequest) => void) {
    const attempts: number[] = [];
    const scripted = {
      deleteDatabase: () => {
        attempts.push(attempts.length);
        const request = {} as IDBOpenDBRequest;
        setTimeout(() => script(request), 0);
        return request;
      },
    } as unknown as IDBFactory;
    return { scripted, attempts };
  }

  it('asks to close other tabs while the delete is blocked, then finishes', async () => {
    localStorage.setItem('kartei.accountsKnown', '1');
    const { scripted } = scriptedFactory((r) => {
      r.onblocked?.(new Event('blocked') as IDBVersionChangeEvent);
      setTimeout(() => {
        r.onsuccess?.(new Event('success'));
      }, 50);
    });
    vi.stubGlobal('indexedDB', scripted);
    const { user, dialog, submit } = await openDialog(() => json(204));
    await user.click(within(dialog).getByLabelText('Auch hier löschen'));
    await user.click(submit);
    expect(await screen.findByText(/andere Tabs mit Kartei-Äffchen schließen/)).toBeVisible();
    expect(await screen.findByText(/alle Daten auf diesem Gerät sind gelöscht/)).toBeVisible();
    expect(localStorage.getItem('kartei.accountsKnown')).toBeNull();
  });

  it('does not restart when the local delete fails, and offers a retry', async () => {
    let failing = true;
    const { scripted, attempts } = scriptedFactory((r) => {
      if (failing) r.onerror?.(new Event('error'));
      else r.onsuccess?.(new Event('success'));
    });
    vi.stubGlobal('indexedDB', scripted);
    const { user, dialog, submit, reload } = await openDialog(() => json(204));
    await user.click(within(dialog).getByLabelText('Auch hier löschen'));
    await user.click(submit);
    expect(await screen.findByText(/konnten nicht entfernt werden/)).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText(/alle Daten auf diesem Gerät sind gelöscht/)).toBeVisible();
    expect(attempts).toHaveLength(2);
  });

  it('deletes nothing locally when the server refuses', async () => {
    const { user, dialog, submit, reload } = await openDialog(() =>
      json(401, { error: 'invalid_credentials' }),
    );
    await user.click(within(dialog).getByLabelText('Auch hier löschen'));
    await user.click(submit);
    expect(await screen.findByText('E-Mail-Adresse oder Passwort stimmen nicht.')).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    expect((await store.decks.list()).map((d) => d.name)).toEqual(['Anatomie']);
    expect(localStorage.getItem('kartei.account')).not.toBeNull();
  });
});

describe('admin area', () => {
  it('sends non-admins to the settings and offers no link', async () => {
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: mira, server }),
    });
    await renderAt('/admin', fetchFn);
    expect(await screen.findByRole('heading', { name: 'Einstellungen' })).toBeInTheDocument();
    expect(await screen.findByText('Angemeldet als Mira')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Verwaltung/ })).not.toBeInTheDocument();
    expect(calls.some((c) => c.key.includes('/api/admin'))).toBe(false);
  });

  it('invites, copies the link to the clipboard, renews and revokes', async () => {
    const open = {
      id: 'i1',
      email: 'melli@example.test',
      createdAt: '2026-12-05T10:00:00.000Z',
      expiresAt: '2026-12-12T10:00:00.000Z',
      usedAt: null,
      revokedAt: null,
      status: 'open',
    };
    let invitations: unknown[] = [];
    const link = 'https://kartei.example.test/einladung#t=abc';
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: lucas, server }),
      'GET /api/admin/invitations': () => json(200, { invitations }),
      'POST /api/admin/invitations': () => {
        invitations = [open];
        return json(201, { invitation: open, link, mailed: false });
      },
      'POST /api/admin/invitations/i1/renew': () =>
        json(200, { invitation: open, link: `${link}2`, mailed: false }),
      'DELETE /api/admin/invitations/i1': () => {
        invitations = [{ ...open, status: 'revoked', revokedAt: '2026-12-06T10:00:00.000Z' }];
        return json(204);
      },
      'GET /api/admin/users': () => json(200, { users: [] }),
    });
    await renderAt('/admin', fetchFn);
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText('E-Mail-Adresse der Person'),
      'melli@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Einladen' }));
    await user.click(await screen.findByRole('button', { name: 'Link kopieren' }));
    expect(await navigator.clipboard.readText()).toBe(link);
    expect(calls.find((c) => c.key === 'POST /api/admin/invitations')?.body).toEqual({
      email: 'melli@example.test',
    });

    await user.click(await screen.findByRole('button', { name: /Erneuern: melli/ }));
    expect(await screen.findByDisplayValue(`${link}2`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Widerrufen: melli/ }));
    expect(await screen.findByText('Widerrufen')).toBeInTheDocument();
  });

  it('resets a link, ends sessions and unlocks a user', async () => {
    const users = [
      {
        id: 'u1',
        email: 'mira@example.test',
        name: 'Mira',
        createdAt: '2026-12-01T10:00:00.000Z',
        sessions: 2,
        lastActiveAt: null,
        locked: true,
      },
    ];
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: lucas, server }),
      'GET /api/admin/invitations': () => json(200, { invitations: [] }),
      'GET /api/admin/users': () => json(200, { users }),
      'POST /api/admin/users/u1/reset-link': () =>
        json(200, { link: 'https://kartei.example.test/passwort-neu#t=x', mailed: false }),
      'POST /api/admin/users/u1/revoke-sessions': () => json(204),
      'POST /api/admin/users/u1/unlock': () => {
        users[0]!.locked = false;
        return json(204);
      },
    });
    await renderAt('/admin', fetchFn);
    const user = userEvent.setup();
    expect(await screen.findByText('Gesperrt')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset-Link: Mira' }));
    expect(
      await screen.findByDisplayValue('https://kartei.example.test/passwort-neu#t=x'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sitzungen beenden: Mira' }));
    await user.click(screen.getByRole('button', { name: 'Entsperren: Mira' }));
    await waitFor(() => expect(screen.queryByText('Gesperrt')).not.toBeInTheDocument());
    expect(calls.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'POST /api/admin/users/u1/revoke-sessions',
        'POST /api/admin/users/u1/unlock',
      ]),
    );
  });
});

describe('legal texts', () => {
  it('shows "Noch nicht hinterlegt" for a text that is not set', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/legal/impressum': () => json(200, { markdown: null }),
    });
    await renderAt('/impressum', fetchFn);
    expect(await screen.findByText('Noch nicht hinterlegt')).toBeInTheDocument();
  });

  it('renders the Markdown text of the privacy page without an account', async () => {
    const { fetchFn } = fakeServer({
      'GET /gesund': () => json(200, { status: 'ok' }),
      'GET /api/legal/datenschutz': () => json(200, { markdown: '## Verantwortlich\n\nMira' }),
    });
    await renderAt('/datenschutz', fetchFn);
    expect(await screen.findByRole('heading', { name: 'Verantwortlich' })).toBeInTheDocument();
  });

  it('tells calmly that the text is not available offline', async () => {
    const { fetchFn } = fakeServer({});
    await renderAt('/impressum', fetchFn);
    expect(await screen.findByText(/kann gerade nicht geladen werden/)).toBeInTheDocument();
  });
});
