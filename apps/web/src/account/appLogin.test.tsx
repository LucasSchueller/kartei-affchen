import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { beginBrowserLogin, endBrowserLogin, readBrowserLogin } from '../platform/browserLogin';
import { AppRouter, createAppRouter } from '../router';
import { AccountProvider } from './AccountProvider';
import type { FetchLike } from './api';
import { navigationHooks } from './navigation';

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const server = { registrationMode: 'invite', mail: false, google: true, passkeys: true };
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

beforeEach(() => localStorage.clear());
afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('sign-in of the packaged app, app side', () => {
  it('opens the page with the hash of the verifier and keeps waiting until it is settled', async () => {
    const url = new URL(await beginBrowserLogin('u1'), 'https://k.example');
    expect(url.pathname).toBe('/app-anmeldung');
    expect(url.searchParams.get('neu')).toBe('1');

    const answer = 'de.amoplex.kartei://anmeldung?code=abc';
    const taken = readBrowserLogin(answer);
    expect(taken).toMatchObject({ code: 'abc', account: 'u1' });
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(taken?.verifier ?? ''),
    );
    expect(url.searchParams.get('c')).toBe(Buffer.from(hash).toString('base64url'));
    // Another app opened the address with a made-up code: the right answer still counts.
    expect(readBrowserLogin('de.amoplex.kartei://anmeldung?code=x')?.verifier).toBe(
      taken?.verifier,
    );
    if (taken) endBrowserLogin(taken);
    expect(readBrowserLogin(answer)).toBeNull();

    if (taken) {
      await beginBrowserLogin(null);
      endBrowserLogin(taken); // settled late, a new sign-in has started since
    }
    expect(readBrowserLogin(answer)).toMatchObject({ account: null });
  });

  it('ignores answers nobody asked for, other addresses and late ones', async () => {
    const answer = 'de.amoplex.kartei://anmeldung?code=abc';
    expect(readBrowserLogin(answer)).toBeNull();
    await beginBrowserLogin(null, localStorage, 0);
    expect(readBrowserLogin('content://files/deck.apkg', localStorage, 1)).toBeNull();
    expect(readBrowserLogin('de.amoplex.kartei://anmeldungx?code=a', localStorage, 1)).toBeNull();
    expect(readBrowserLogin(answer, localStorage, 16 * 60 * 1000)).toBeNull();
  });
});

describe('sign-in of the packaged app, browser side', () => {
  const renderPage = async (query: string, routes: Record<string, (body: unknown) => Response>) => {
    window.history.replaceState(null, '', `/app-anmeldung${query}`);
    const calls: { key: string; body: unknown }[] = [];
    const fetchFn: FetchLike = async (path, init) => {
      const key = `${init?.method ?? 'GET'} ${path}`;
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ key, body });
      if (key === 'GET /gesund') return json(200, { accounts: true });
      const route = routes[key];
      if (!route) throw new TypeError('network down');
      return Promise.resolve(route(body));
    };
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/app-anmeldung'] }));
    render(
      <I18nextProvider i18n={await initI18n()}>
        <AccountProvider fetchFn={fetchFn}>
          <AppRouter router={router} />
        </AccountProvider>
      </I18nextProvider>,
    );
    return { calls, router };
  };
  const signedIn = { 'GET /api/auth/me': () => json(200, { user: mira, server }) };

  it('hands the account over only after the person agreed', async () => {
    const assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    const { calls } = await renderPage(`?c=${CHALLENGE}`, {
      ...signedIn,
      'POST /api/auth/app/code': () => json(200, { code: 'one-time' }),
    });
    const button = await screen.findByRole('button', { name: 'Ja, in der App anmelden' });
    expect(screen.getByText(/mira@example\.test/)).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/auth/app/code')).toBe(false);

    await userEvent.setup().click(button);
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('de.amoplex.kartei://anmeldung?code=one-time'),
    );
    expect(calls.find((c) => c.key === 'POST /api/auth/app/code')?.body).toEqual({
      challenge: CHALLENGE,
      fresh: false,
    });
    expect(screen.getByRole('link', { name: 'App öffnen' })).toHaveAttribute(
      'href',
      'de.amoplex.kartei://anmeldung?code=one-time',
    );
  });

  it('asks to sign in first and stays on the page afterwards', async () => {
    const { router } = await renderPage(`?c=${CHALLENGE}`, {
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/sign-in': () => json(200, { user: mira }),
      'POST /api/auth/google/start': () => json(422, { error: 'validation' }),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-Mail-Adresse'), mira.email);
    await user.type(screen.getByLabelText('Passwort'), 'geheim-genug');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect(await screen.findByRole('button', { name: 'Ja, in der App anmelden' })).toBeEnabled();
    expect(router.state.location.pathname).toBe('/app-anmeldung');
  });

  it('comes back from Google to the same sign-in', async () => {
    const { calls } = await renderPage(`?c=${CHALLENGE}&neu=1`, {
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/google/start': () => json(200, { url: 'https://accounts.example.test/x' }),
    });
    vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Mit Google anmelden' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /api/auth/google/start')?.body).toEqual({
        mode: 'signIn',
        returnTo: `/app-anmeldung?c=${CHALLENGE}&neu=1`,
      }),
    );
  });

  it('offers the same sign-in again when Google refused', async () => {
    const { calls } = await renderPage(`?c=${CHALLENGE}&error=access_denied`, {
      'GET /api/auth/me': () => json(200, { user: null, server }),
      'POST /api/auth/google/start': () => json(200, { url: 'https://accounts.example.test/x' }),
    });
    vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Mit Google anmelden' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /api/auth/google/start')?.body).toMatchObject({
        returnTo: `/app-anmeldung?c=${CHALLENGE}`,
      }),
    );
  });

  it('confirms with the password when the app needs a fresh session', async () => {
    const assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
    let fresh = false;
    await renderPage(`?c=${CHALLENGE}&neu=1`, {
      ...signedIn,
      'GET /api/auth/methods': () =>
        json(200, { password: true, google: { linked: false }, passkeys: [] }),
      'POST /api/auth/app/code': () =>
        fresh ? json(200, { code: 'later' }) : json(403, { error: 'REAUTH_REQUIRED' }),
      'POST /api/auth/reauth': () => {
        fresh = true;
        return json(200, { user: mira });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ja, in der App anmelden' }));
    await user.type(await screen.findByLabelText('Dein Passwort'), 'geheim-genug');
    await user.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('de.amoplex.kartei://anmeldung?code=later'),
    );
  });

  it('explains itself when opened without the app', async () => {
    await renderPage('', signedIn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Starte die Anmeldung bitte in der App',
    );
  });
});
