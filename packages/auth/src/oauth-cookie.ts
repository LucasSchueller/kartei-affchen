import { createHmac, timingSafeEqual } from 'node:crypto';

/** Name of the cookie that carries the intent of a Google flow across the redirect (ADR 0020 section 3). */
export const OAUTH_COOKIE = 'ka_oauth';
export const OAUTH_COOKIE_PATH = '/api/auth/ba/callback';
export const OAUTH_COOKIE_SECONDS = 10 * 60;

export interface OAuthCookieData {
  mode: 'signIn' | 'register' | 'link';
  /** Invitation to claim (mode `register`). */
  invitationId?: string;
  /** Account to link (mode `link`). */
  userId?: string;
  /** Expiry, seconds since the epoch. */
  exp: number;
}

const sign = (key: Buffer, payload: string): string =>
  createHmac('sha256', key).update(payload).digest('base64url');

/** `base64url(json).hmac`. The key comes from `deriveKey(secret, 'oauth')`. */
export function signOAuthCookie(key: Buffer, data: OAuthCookieData): string {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${sign(key, payload)}`;
}

/** The data if signature and expiry are valid, else null. */
export function verifyOAuthCookie(
  key: Buffer,
  value: string,
  nowMs: number,
): OAuthCookieData | null {
  const dot = value.indexOf('.');
  if (dot <= 0 || value.length > 1024) return null;
  const payload = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(sign(key, payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Partial<OAuthCookieData>;
    if (typeof data.exp !== 'number' || data.exp * 1000 <= nowMs) return null;
    if (data.mode !== 'signIn' && data.mode !== 'register' && data.mode !== 'link') return null;
    return {
      mode: data.mode,
      exp: data.exp,
      ...(typeof data.invitationId === 'string' ? { invitationId: data.invitationId } : {}),
      ...(typeof data.userId === 'string' ? { userId: data.userId } : {}),
    };
  } catch {
    return null;
  }
}

/** Reads one cookie from a `Cookie` header. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** `Set-Cookie` line for the flow cookie; `value` null deletes it. */
export function oauthSetCookie(value: string | null, secure: boolean): string {
  const attrs = [
    `${OAUTH_COOKIE}=${value ?? ''}`,
    `Path=${OAUTH_COOKIE_PATH}`,
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${String(value === null ? 0 : OAUTH_COOKIE_SECONDS)}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}
