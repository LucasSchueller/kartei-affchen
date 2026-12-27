import type { AppSession } from './session';

/** Header of the server with a new session token, `none` when the session ended (ADR 0028). */
const SESSION_HEADER = 'X-Kartei-Session';
const SESSION_NONE = 'none';

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

let appFetch: Fetch | null = null;

/** `fetch` for the packaged app: absolute address, bearer token instead of cookies. */
export function createAppFetch(
  serverUrl: string,
  session: AppSession,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Fetch {
  return async (path, init = {}) => {
    // Only paths of our own server ever get the token.
    if (!path.startsWith('/') || path.startsWith('//')) throw new TypeError('not a server path');
    const token = session.current();
    const headers = new Headers(init.headers);
    if (token !== null) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetchFn(serverUrl + path, { ...init, headers, credentials: 'omit' });
    const next = res.headers.get(SESSION_HEADER);
    if (next !== null) session.replace(token, next === SESSION_NONE ? null : next);
    return res;
  };
}

/** Called once at the start of the packaged app, before anything talks to the server. */
export function installAppFetch(fetchFn: Fetch): void {
  appFetch = fetchFn;
}

/** `fetch` for paths of our server, on the web and in the packaged app. */
export const serverFetch: Fetch = (path, init) =>
  appFetch ? appFetch(path, init) : fetch(path, init);
