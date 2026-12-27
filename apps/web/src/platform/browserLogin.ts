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
 * the system may end the app while the browser is in front.
 */
export async function beginBrowserLogin(
  fresh: boolean,
  storage: Keep = localStorage,
  now: number = Date.now(),
): Promise<string> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  storage.setItem(KEY, JSON.stringify({ verifier, until: now + VALID_MS }));
  const query = `c=${base64url(new Uint8Array(hash))}${fresh ? '&neu=1' : ''}`;
  return `${SERVER_URL}${APP_LOGIN_PATH}?${query}`;
}

/**
 * Code and verifier if `url` is the answer to a sign-in started on this device, else null. Other
 * apps can open the address too: without a started sign-in it does nothing.
 */
export function takeBrowserLogin(
  url: string,
  storage: Keep = localStorage,
  now: number = Date.now(),
): { code: string; verifier: string } | null {
  if (!url.startsWith(`${RETURN_URL}?`)) return null;
  const code = new URLSearchParams(url.slice(RETURN_URL.length + 1)).get('code');
  const raw = storage.getItem(KEY);
  if (code === null || raw === null) return null;
  storage.removeItem(KEY);
  try {
    const { verifier, until } = JSON.parse(raw) as { verifier?: unknown; until?: unknown };
    if (typeof verifier !== 'string' || typeof until !== 'number' || until <= now) return null;
    return { code, verifier };
  } catch {
    return null; // damaged entry: the person starts the sign-in again
  }
}

const listeners = new Set<() => void>();

/** Tells waiting dialogs that the app got a session from the browser. */
export const browserLoginDone = {
  emit(): void {
    for (const l of [...listeners]) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Opens the browser to sign in, or (`fresh`) to confirm a sensitive change. */
export async function openBrowserLogin(fresh: boolean): Promise<void> {
  if (!__APP_SHELL__) return;
  const { openBrowser } = await import('./native');
  await openBrowser(await beginBrowserLogin(fresh));
}

/** Opens a page of the web app in the browser. */
export async function openInBrowser(path: `/${string}`): Promise<void> {
  if (!__APP_SHELL__) return;
  const { openBrowser } = await import('./native');
  await openBrowser(SERVER_URL + path);
}
