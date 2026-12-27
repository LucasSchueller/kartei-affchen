import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { beginBrowserLogin, openBrowserLogin } from '../platform/browserLogin';
import BrowserLoginReturn from '../platform/BrowserLoginReturn';
import { AccountProvider } from './AccountProvider';
import { useReauth } from './reauth';
import { useAccountContext } from './useAccount';

// The packaged app: the constant is set at build time, the plugins only exist on a device.
vi.mock('../platform/shell', () => ({ IS_APP: true, SERVER_URL: 'https://k.example' }));
const native = vi.hoisted((): { onUrl: (url: string) => void } => ({ onUrl: () => undefined }));
vi.mock('../platform/native', () => ({
  listenForUrls: (onUrl: (url: string) => void) => {
    native.onUrl = onUrl;
    return () => undefined;
  },
}));
vi.mock('../platform/browserLogin', async (original) => ({
  ...(await original<typeof import('../platform/browserLogin')>()),
  openBrowserLogin: vi.fn(() => Promise.resolve()),
}));

const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
const server = {
  registrationMode: 'invite',
  mail: false,
  google: true,
  passkeys: true,
  appLogin: true,
};
const RETURN = 'de.amoplex.kartei://anmeldung?code=abc';

beforeEach(() => localStorage.clear());

it('offers the browser for Google and passkeys and signs in with what it brings back', async () => {
  const onSignedIn = vi.fn();
  const redeemed: unknown[] = [];
  let status = 410;
  let offline = false;
  const fetchFn = (path: string, init?: RequestInit): Promise<Response> => {
    if (path === '/gesund') return Promise.resolve(json(200, { accounts: true }));
    if (path === '/api/auth/me') return Promise.resolve(json(200, { user: null, server }));
    redeemed.push([path, JSON.parse(init?.body as string)]);
    if (offline) return Promise.reject(new TypeError('network down'));
    return Promise.resolve(
      status === 200 ? json(200, { user: mira }) : json(status, { error: 'token_invalid' }),
    );
  };
  render(
    <I18nextProvider i18n={await initI18n()}>
      <AccountProvider fetchFn={fetchFn}>
        <BrowserLoginReturn onSignedIn={onSignedIn} />
        <AppRouter
          router={createAppRouter(createMemoryHistory({ initialEntries: ['/anmelden'] }))}
        />
      </AccountProvider>
    </I18nextProvider>,
  );
  await userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'Mit Google oder Passkey anmelden' }));
  expect(openBrowserLogin).toHaveBeenCalledWith(null);
  expect(screen.queryByRole('button', { name: 'Mit Google anmelden' })).not.toBeInTheDocument();

  native.onUrl(RETURN); // nothing was started: another app opened the address
  expect(redeemed).toEqual([]);

  await beginBrowserLogin(null);
  native.onUrl(`${RETURN}x`); // a foreign code
  expect(await screen.findByText(/aus dem Browser ist abgelaufen/)).toBeInTheDocument();
  expect(onSignedIn).not.toHaveBeenCalled();

  // The right code without a connection: tapping "App öffnen" again retries, a double delivery not.
  offline = true;
  native.onUrl(RETURN);
  await waitFor(() => expect(redeemed).toHaveLength(2));
  await waitFor(() =>
    expect(screen.queryByText(/aus dem Browser ist abgelaufen/)).not.toBeInTheDocument(),
  );
  offline = false;
  status = 200;
  native.onUrl(RETURN); // the same sign-in goes on
  native.onUrl(RETURN);
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
  expect(redeemed).toHaveLength(3);
  expect(redeemed.at(-1)).toMatchObject(['/api/auth/app/session', { code: 'abc' }]);
  expect(screen.queryByText(/aus dem Browser ist abgelaufen/)).not.toBeInTheDocument();
  expect(await screen.findByText('Angemeldet als Mira')).toBeInTheDocument();
});

it('repeats a sensitive change after the confirmation in the browser', async () => {
  let fresh = false;
  const sent: unknown[] = [];
  const fetchFn = (path: string, init?: RequestInit): Promise<Response> => {
    if (path === '/gesund') return Promise.resolve(json(200, { accounts: true }));
    if (path === '/api/auth/me') return Promise.resolve(json(200, { user: mira, server }));
    fresh = true;
    sent.push(JSON.parse(init?.body as string));
    return Promise.resolve(json(200, { user: mira }));
  };
  function Change() {
    const { api } = useAccountContext();
    const { run, dialog } = useReauth({ api, hasPassword: false, hasPasskey: true });
    const change = () =>
      run(() =>
        Promise.resolve(
          fresh
            ? { ok: true as const, data: null }
            : {
                ok: false as const,
                kind: 'http' as const,
                status: 403,
                error: 'REAUTH_REQUIRED' as const,
              },
        ),
      ).then((r) => {
        document.title = r.ok ? 'changed' : 'refused';
      });
    return (
      <>
        <button type="button" onClick={() => void change()}>
          change
        </button>
        {dialog}
      </>
    );
  }
  render(
    <I18nextProvider i18n={await initI18n()}>
      <AccountProvider fetchFn={fetchFn}>
        <BrowserLoginReturn onSignedIn={() => undefined} />
        <Change />
      </AccountProvider>
    </I18nextProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'change' }));
  await user.click(await screen.findByRole('button', { name: 'Im Browser bestätigen' }));
  expect(openBrowserLogin).toHaveBeenLastCalledWith('u1');
  await beginBrowserLogin('u1');
  native.onUrl(RETURN);
  await waitFor(() => expect(document.title).toBe('changed'));
  expect(sent).toMatchObject([{ code: 'abc', account: 'u1' }]);
});
