import { CLIENT_IP_HEADER, type BetterAuthInstance } from './better-auth.js';
import { oauthCallbackContext, type OAuthCallbackContext } from './context.js';
import type { InvitationStore } from './invitations.js';
import { OAUTH_COOKIE, oauthSetCookie, readCookie, verifyOAuthCookie } from './oauth-cookie.js';

/** Where Better Auth's handler is mounted (`basePath` in `better-auth.ts`). */
export const BA_BASE_PATH = '/api/auth/ba';

/**
 * The only Better Auth paths reachable over HTTP (ADR 0020 section 2). Everything else under
 * `/api/auth/ba/*` is 404. Real names checked against `@better-auth/passkey@1.7.29`: they match
 * the ADR (`passkey/generate-register-options`, ... and `callback/:id`).
 */
export const BA_ALLOWED: ReadonlySet<string> = new Set([
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'GET /passkey/generate-authenticate-options',
  'POST /passkey/verify-authentication',
  'GET /callback/google',
]);

/** Request headers that may reach Better Auth; forwarding headers never do. */
const FORWARDED = ['cookie', 'content-type', 'user-agent', 'origin', 'referer', 'sec-fetch-site'];

const json = (status: number, body: unknown, headers?: Headers): Response => {
  const h = new Headers(headers);
  h.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers: h });
};

export interface BaHandlerDeps {
  auth: BetterAuthInstance;
  baseUrl: string;
  secure: boolean;
  googleEnabled: boolean;
  oauthKey: Buffer;
  invitations: InvitationStore;
  now: () => Date;
  /** Id of the user the cookie belongs to, or null (callback in `link` mode). */
  sessionUserId: (cookie: string | null) => Promise<string | null>;
  /** Called after a passkey was stored for the session behind `cookie`. */
  onPasskeyAdded: (cookie: string | null) => Promise<void>;
}

export interface BaRequestMeta {
  clientIp: string;
  cookie: string | null;
}

/** Maps Better Auth's error bodies to `{ error: CODE }`; a stale session becomes `REAUTH_REQUIRED`. */
async function translate(res: Response): Promise<Response> {
  if (res.status < 400 || !(res.headers.get('content-type') ?? '').includes('json')) return res;
  let code = 'ERROR';
  try {
    const body = (await res.json()) as { code?: unknown };
    if (typeof body.code === 'string') code = body.code;
  } catch {
    code = 'ERROR'; // not JSON: keep the generic code
  }
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  if (code === 'SESSION_NOT_FRESH') return json(403, { error: 'REAUTH_REQUIRED' }, headers);
  return json(res.status, { error: code }, headers);
}

/** Better Auth's HTTP handler behind the positive list (ADR 0020 sections 2 and 3). */
export function createBaHandler(d: BaHandlerDeps) {
  const origin = new URL(d.baseUrl).origin;

  return async function handleBa(request: Request, meta: BaRequestMeta): Promise<Response> {
    const url = new URL(request.url);
    const sub = url.pathname.startsWith(`${BA_BASE_PATH}/`)
      ? url.pathname.slice(BA_BASE_PATH.length)
      : null;
    if (sub === null || !BA_ALLOWED.has(`${request.method} ${sub}`)) {
      return json(404, { error: 'not_found' });
    }
    if (sub === '/callback/google' && !d.googleEnabled) return json(404, { error: 'not_found' });

    // A fresh request: only known headers, the trusted client address, the configured origin.
    const headers = new Headers();
    for (const name of FORWARDED) {
      const v = request.headers.get(name);
      if (v !== null) headers.set(name, v);
    }
    headers.set(CLIENT_IP_HEADER, meta.clientIp);
    const body = request.method === 'GET' ? undefined : await request.arrayBuffer();
    const forwarded = new Request(new URL(url.pathname + url.search, origin), {
      method: request.method,
      headers,
      ...(body === undefined ? {} : { body }),
    });

    if (sub === '/callback/google') return callback(forwarded, meta);

    const res = await d.auth.handler(forwarded);
    if (sub === '/passkey/verify-registration' && res.status === 200) {
      await d.onPasskeyAdded(meta.cookie);
    }
    return translate(res);
  };

  async function callback(forwarded: Request, meta: BaRequestMeta): Promise<Response> {
    const raw = readCookie(meta.cookie, OAUTH_COOKIE);
    const data = raw ? verifyOAuthCookie(d.oauthKey, raw, d.now().getTime()) : null;
    const clear = oauthSetCookie(null, d.secure);
    const fail = (error: string): Response => {
      const h = new Headers({ location: `/konto?error=${error}` });
      h.append('set-cookie', clear);
      return new Response(null, { status: 302, headers: h });
    };

    const flow: OAuthCallbackContext = {
      invitation: null,
      claimedId: null,
      userId: null,
      registered: false,
    };
    if (data?.mode === 'register' && data.invitationId) {
      const open = await d.invitations.openById(data.invitationId);
      // A used or revoked invitation leaves `flow.invitation` empty: no account is created.
      if (open) flow.invitation = { invitationId: open.id, email: open.email };
    }
    if (data?.mode === 'link') {
      // The one who started linking must still be the one signed in.
      if (!data.userId || (await d.sessionUserId(meta.cookie)) !== data.userId) {
        return fail('link_session_changed');
      }
    }

    let res: Response;
    try {
      res = await oauthCallbackContext.run(flow, () => d.auth.handler(forwarded));
    } finally {
      // The claim belongs to an account that was never created: free the invitation again.
      if (flow.claimedId && !flow.userId) await d.invitations.release(flow.claimedId);
    }
    const out = new Headers(res.headers);
    out.append('set-cookie', clear);
    return new Response(res.body, { status: res.status, headers: out });
  }
}
