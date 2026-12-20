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
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { AccountProvider } from './AccountProvider';
import type { FetchLike, MethodsView } from './api';
import { navigationHooks } from './navigation';

const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const serverWithGoogle = { registrationMode: 'invite', mail: false, google: true, passkeys: true };
const serverWithoutGoogle = { ...serverWithGoogle, google: false };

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

const passkey = (id: string, name: string) => ({
  id,
  name,
  createdAt: '2026-12-01T10:00:00.000Z',
  deviceType: 'multiDevice',
  backedUp: true,
});

describe('sign-in page', () => {
  it('shows the Google button only when the server offers Google', async () => {
    const signedOut = (server: object) => ({
      'GET /api/auth/me': () => json(200, { user: null, server }),
    });
    const withGoogle = fakeServer(signedOut(serverWithGoogle));
    await renderAt('/anmelden', withGoogle.fetchFn);
    expect(await screen.findByRole('button', { name: 'Mit Google anmelden' })).toBeInTheDocument();
    // without WebAuthn in the browser there is no passkey button
    expect(screen.queryByRole('button', { name: 'Mit Passkey anmelden' })).not.toBeInTheDocument();
  });

  it('hides the Google button when the server does not offer it', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithoutGoogle }),
    });
    await renderAt('/anmelden', fetchFn);
    expect(await screen.findByLabelText('E-Mail-Adresse')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mit Google anmelden' })).not.toBeInTheDocument();
  });

  it('starts Google and navigates to the address the server returns', async () => {
    const assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithGoogle }),
      'POST /api/auth/google/start': () => json(200, { url: 'https://accounts.example.test/x' }),
    });
    await renderAt('/anmelden', fetchFn);
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Mit Google anmelden' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.example.test/x'));
    expect(calls.find((c) => c.key === 'POST /api/auth/google/start')?.body).toMatchObject({
      mode: 'signIn',
    });
  });

  it('offers the passkey button and marks the e-mail field for autofill when the browser can', async () => {
    const fake = Object.assign(function PublicKeyCredential() {}, {
      isConditionalMediationAvailable: () => Promise.resolve(true),
    });
    vi.stubGlobal('PublicKeyCredential', fake);
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithoutGoogle }),
      // never answers: the conditional ceremony just waits, as in a real browser
      'GET /api/auth/ba/passkey/generate-authenticate-options': () => json(500, { error: 'ERROR' }),
    });
    await renderAt('/anmelden', fetchFn);
    expect(await screen.findByRole('button', { name: 'Mit Passkey anmelden' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText('E-Mail-Adresse')).toHaveAttribute(
        'autocomplete',
        'username webauthn',
      ),
    );
  });

  it('does not use autofill when conditional mediation is unavailable', async () => {
    const fake = Object.assign(function PublicKeyCredential() {}, {
      isConditionalMediationAvailable: () => Promise.resolve(false),
    });
    vi.stubGlobal('PublicKeyCredential', fake);
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithoutGoogle }),
    });
    await renderAt('/anmelden', fetchFn);
    expect(await screen.findByRole('button', { name: 'Mit Passkey anmelden' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-Mail-Adresse')).toHaveAttribute('autocomplete', 'username');
  });

  it('explains an error Google sent the person back with', async () => {
    window.history.replaceState(null, '', '/anmelden?error=invitation_required');
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithGoogle }),
    });
    await renderAt('/anmelden', fetchFn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Für neue Konten brauchst du eine Einladung',
    );
    expect(window.location.search).toBe('');
  });
});

describe('invitation page', () => {
  it('registers with Google using the invitation token', async () => {
    window.history.replaceState(null, '', '/einladung#t=tok123');
    const assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithGoogle }),
      'POST /api/auth/invitation/check': () =>
        json(200, { email: 'neu@example.test', expiresAt: '2027-01-01T00:00:00.000Z' }),
      'POST /api/auth/google/start': () => json(200, { url: 'https://accounts.example.test/r' }),
    });
    await renderAt('/einladung', fetchFn);
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Mit Google registrieren' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.example.test/r'));
    expect(calls.find((c) => c.key === 'POST /api/auth/google/start')?.body).toEqual({
      mode: 'register',
      invitationToken: 'tok123',
    });
  });

  it('shows no Google registration without Google on the server', async () => {
    window.history.replaceState(null, '', '/einladung#t=tok123');
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithoutGoogle }),
      'POST /api/auth/invitation/check': () =>
        json(200, { email: 'neu@example.test', expiresAt: '2027-01-01T00:00:00.000Z' }),
    });
    await renderAt('/einladung', fetchFn);
    expect(await screen.findByRole('button', { name: 'Konto anlegen' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mit Google registrieren' }),
    ).not.toBeInTheDocument();
  });

  it('says why a Google registration was refused', async () => {
    window.history.replaceState(null, '', '/einladung?error=invitation_email_mismatch');
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: null, server: serverWithGoogle }),
    });
    await renderAt('/einladung', fetchFn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Diese Einladung gilt für eine andere Adresse',
    );
  });
});

describe('sign-in methods in the account settings', () => {
  interface Setup {
    methods: MethodsView;
    google?: boolean;
    extra?: Record<string, Handler>;
  }
  async function open({ methods, google = true, extra = {} }: Setup) {
    let current = methods;
    const state = {
      get methods() {
        return current;
      },
      set methods(value: MethodsView) {
        current = value;
      },
    };
    const { fetchFn, calls } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: mira, server: serverWithGoogle }),
      'GET /api/auth/sessions': () => json(200, { sessions: [] }),
      'GET /api/auth/meta': () => json(200, { ...serverWithGoogle, google }),
      'GET /api/auth/methods': () => json(200, current),
      ...extra,
    });
    await renderAt('/konto', fetchFn);
    return { state, calls, user: userEvent.setup() };
  }

  it('lists passkeys and renames one', async () => {
    const { state, calls, user } = await open({
      methods: {
        password: true,
        google: { linked: false },
        passkeys: [passkey('p1', 'Laptop'), passkey('p2', 'Handy')],
      },
      extra: {
        'POST /api/auth/passkeys/rename': () => json(204),
      },
    });
    expect(await screen.findByText('Laptop')).toBeInTheDocument();
    expect(screen.getByText('Handy')).toBeInTheDocument();
    expect(state.methods.passkeys).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Umbenennen: Handy' }));
    const field = screen.getByLabelText('Neuer Name');
    await user.clear(field);
    await user.type(field, 'Tablet');
    await user.click(screen.getByRole('button', { name: 'Namen speichern' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /api/auth/passkeys/rename')?.body).toEqual({
        id: 'p2',
        name: 'Tablet',
      }),
    );
    expect(await screen.findByText('Name gespeichert.')).toBeInTheDocument();
  });

  it('does not let the last sign-in way be removed', async () => {
    await open({
      methods: { password: false, google: { linked: false }, passkeys: [passkey('p1', 'Laptop')] },
    });
    const remove = await screen.findByRole('button', { name: 'Entfernen: Laptop' });
    expect(remove).toBeDisabled();
    expect(screen.getByText(/Das ist dein letzter Anmeldeweg/)).toBeInTheDocument();
  });

  it('does not let Google be unlinked when it is the only way left', async () => {
    await open({
      methods: { password: false, google: { linked: true, email: 'm@example.test' }, passkeys: [] },
    });
    expect(await screen.findByText('Verknüpft mit m@example.test')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verknüpfung trennen' })).toBeDisabled();
  });

  it('removes a passkey when another way is left', async () => {
    const { state, calls, user } = await open({
      methods: { password: true, google: { linked: false }, passkeys: [passkey('p1', 'Laptop')] },
      extra: {
        'POST /api/auth/passkeys/delete': () => json(204),
      },
    });
    const remove = await screen.findByRole('button', { name: 'Entfernen: Laptop' });
    expect(remove).toBeEnabled();
    state.methods = { password: true, google: { linked: false }, passkeys: [] };
    await user.click(remove);
    expect(await screen.findByText('Passkey entfernt.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/auth/passkeys/delete')?.body).toEqual({
      id: 'p1',
    });
    expect(screen.queryByText('Laptop')).not.toBeInTheDocument();
  });

  it('asks for the password on 403 REAUTH_REQUIRED and repeats the action', async () => {
    let fresh = false;
    const { state, calls, user } = await open({
      methods: { password: true, google: { linked: false }, passkeys: [passkey('p1', 'Laptop')] },
      extra: {
        'POST /api/auth/passkeys/delete': () =>
          fresh ? json(204) : json(403, { error: 'REAUTH_REQUIRED' }),
        'POST /api/auth/reauth': (body) => {
          if ((body as { password: string }).password !== 'richtig-1') {
            return json(401, { error: 'invalid_credentials' });
          }
          fresh = true;
          return json(200, { user: mira });
        },
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Entfernen: Laptop' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Bitte bestätige, dass du es bist')).toBeInTheDocument();
    // a wrong password keeps the dialog open and explains
    await user.type(within(dialog).getByLabelText('Dein Passwort'), 'falsch-1');
    await user.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(await within(dialog).findByText('Das Passwort stimmt nicht.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'POST /api/auth/passkeys/delete')).toHaveLength(1);

    state.methods = { password: true, google: { linked: false }, passkeys: [] };
    await user.clear(within(dialog).getByLabelText('Dein Passwort'));
    await user.type(within(dialog).getByLabelText('Dein Passwort'), 'richtig-1');
    await user.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    expect(await screen.findByText('Passkey entfernt.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'POST /api/auth/passkeys/delete')).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the result of the first try when the confirmation is cancelled', async () => {
    const { calls, user } = await open({
      methods: { password: true, google: { linked: true, email: 'm@example.test' }, passkeys: [] },
      extra: { 'POST /api/auth/google/unlink': () => json(403, { error: 'REAUTH_REQUIRED' }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Verknüpfung trennen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bitte bestätige zuerst');
    expect(calls.filter((c) => c.key === 'POST /api/auth/google/unlink')).toHaveLength(1);
  });

  it('explains 409 LAST_METHOD from the server in plain words', async () => {
    const { user } = await open({
      // the page believes a password exists, the server says it was the last way
      methods: { password: true, google: { linked: true, email: 'm@example.test' }, passkeys: [] },
      extra: { 'POST /api/auth/google/unlink': () => json(409, { error: 'LAST_METHOD' }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Verknüpfung trennen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Das ist dein letzter Anmeldeweg');
  });

  it('links Google and navigates to the address the server returns', async () => {
    const assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    const { calls, user } = await open({
      methods: { password: true, google: { linked: false }, passkeys: [] },
      extra: {
        'POST /api/auth/google/start': () => json(200, { url: 'https://accounts.example.test/l' }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Mit Google verknüpfen' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.example.test/l'));
    expect(calls.find((c) => c.key === 'POST /api/auth/google/start')?.body).toEqual({
      mode: 'link',
      returnTo: '/konto',
    });
  });

  it('offers no Google link when the server has no Google and none is linked', async () => {
    await open({
      methods: { password: true, google: { linked: false }, passkeys: [] },
      google: false,
    });
    expect(await screen.findByText('Noch kein Passkey hinterlegt.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mit Google verknüpfen' })).not.toBeInTheDocument();
  });

  it('lets an account without a password set one', async () => {
    const { state, calls, user } = await open({
      methods: { password: false, google: { linked: true, email: 'm@example.test' }, passkeys: [] },
      extra: { 'POST /api/auth/password/set': () => json(204) },
    });
    expect(screen.queryByLabelText('Aktuelles Passwort')).not.toBeInTheDocument();
    // the set form replaces the change form once the methods are known
    await screen.findByText(/Du hast noch kein Passwort/);
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    state.methods = {
      password: true,
      google: { linked: true, email: 'm@example.test' },
      passkeys: [],
    };
    await user.click(screen.getByRole('button', { name: 'Passwort festlegen' }));
    expect(await screen.findByText('Passwort festgelegt.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/auth/password/set')?.body).toEqual({
      newPassword: 'neues-passwort-1',
    });
    // now the account has a password: the change form replaces the set form
    expect(await screen.findByLabelText('Aktuelles Passwort')).toBeInTheDocument();
  });

  it('tells an account without password or passkey to sign in again when a confirmation is due', async () => {
    const { user } = await open({
      methods: { password: false, google: { linked: true, email: 'm@example.test' }, passkeys: [] },
      extra: { 'POST /api/auth/password/set': () => json(403, { error: 'REAUTH_REQUIRED' }) },
    });
    // the set form replaces the change form once the methods are known
    await screen.findByText(/Du hast noch kein Passwort/);
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    await user.click(screen.getByRole('button', { name: 'Passwort festlegen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Dein Passwort')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Melde dich neu an/)).toBeInTheDocument();
  });

  it('shows the error Google came back with after linking', async () => {
    window.history.replaceState(null, '', '/konto?error=account_already_linked_to_different_user');
    await open({ methods: { password: true, google: { linked: false }, passkeys: [] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Dieses Google-Konto gehört schon zu einem anderen Konto',
    );
  });
});
