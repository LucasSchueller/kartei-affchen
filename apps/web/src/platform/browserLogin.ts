import { SERVER_URL } from './shell';

/*
 * Sign-in of the packaged app through the system's browser (ADR 0033). Google refuses WebViews and
 * passkeys belong to the server's domain, the browser can do both. It sends a one-time code back
 * that is worthless without the verifier kept here (PKCE).
 */

/** Page of the web app that signs the app in; `c` is the challenge, `neu` asks for a fresh sign-in. */
export const APP_LOGIN_PATH = '/app-anmeldung';
/** Address that opens the packaged app (AndroidManifest.xml, Info.plist). */
const RETURN_URL = 'de.amoplex.kartei://anmeldung';

const KEY = 'kartei.browserLogin';
/** Time to sign in: the browser may ask for a second factor or a new password. */
const VALID_MS = 15 * 60 * 1000;

export const appReturnUrl = (code: string): string => `${RETURN_URL}?code=${code}`;

export const isChallenge = (value: string | null): value is string =>
  value !== null && /^[\w-]{43}$/.test(value);

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

type Keep = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Remembers a new verifier and returns the address for the browser. Stored, not only in memory:
 * the system may end the app while the browser is in front. `account` is the id of the account that
 * confirms a sensitive change with a fresh sign-in, null for signing in.
 */
export async function beginBrowserLogin(
  account: string | null,
  storage: Keep = localStorage,
  now: number = Date.now(),
): Promise<string> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  storage.setItem(KEY, JSON.stringify({ verifier, account, until: now + VALID_MS }));
  const query = `c=${base64url(new Uint8Array(hash))}${account === null ? '' : '&neu=1'}`;
  return `${SERVER_URL}${APP_LOGIN_PATH}?${query}`;
}

export interface BrowserLogin {
  code: string;
  verifier: string;
  account: string | null;
}

function waiting(storage: Keep, now: number): Omit<BrowserLogin, 'code'> | null {
  const raw = storage.getItem(KEY);
  if (raw === null) return null;
  try {
    const { verifier, account, until } = JSON.parse(raw) as Record<string, unknown>;
    if (typeof verifier !== 'string' || typeof until !== 'number' || until <= now) return null;
    return { verifier, account: typeof account === 'string' ? account : null };
  } catch {
    return null; // damaged entry: the person starts the sign-in again
  }
}

/**
 * What to redeem if `url` is an answer to the sign-in started on this device, else null. Other
 * apps can open the address too: without a started sign-in it does nothing, and with one it stays
 * open until `endBrowserLogin`, so a foreign code cannot end it.
 */
export function readBrowserLogin(
  url: string,
  storage: Keep = localStorage,
  now: number = Date.now(),
): BrowserLogin | null {
  if (!url.startsWith(`${RETURN_URL}?`)) return null;
  const code = new URLSearchParams(url.slice(RETURN_URL.length + 1)).get('code');
  const login = waiting(storage, now);
  return code === null || login === null ? null : { code, ...login };
}

/** Whether this sign-in is still the one the app waits for. */
export const isWaitingFor = (login: BrowserLogin, storage: Keep = localStorage): boolean =>
  waiting(storage, Date.now())?.verifier === login.verifier;

/** Forgets the sign-in once it is settled; one started since then stays. */
export function endBrowserLogin(login: BrowserLogin, storage: Keep = localStorage): void {
  if (isWaitingFor(login, storage)) storage.removeItem(KEY);
}

const listeners = new Set<() => void>();

/** Tells the waiting dialog that the browser confirmed the sensitive change. */
export const browserLoginDone = {
  emit(): void {
    for (const l of [...listeners]) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Opens the browser to sign in (null) or to confirm a sensitive change of this account. */
export async function openBrowserLogin(account: string | null): Promise<void> {
  if (!__APP_SHELL__) return;
  const { openBrowser } = await import('./native');
  await openBrowser(await beginBrowserLogin(account));
}

/** Opens a page of the web app in the browser. */
export async function openInBrowser(path: `/${string}`): Promise<void> {
  if (!__APP_SHELL__) return;
  const { openBrowser } = await import('./native');
  await openBrowser(SERVER_URL + path);
}
