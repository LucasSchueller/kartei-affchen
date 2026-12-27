import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { makeSignature } from 'better-auth/crypto';
import { and, eq, gt } from 'drizzle-orm';
import { newId } from '@kartei/core';
import { schema, type Db } from '@kartei/db';
import { SESSION_SECONDS } from './better-auth.js';

/** Time between the redirect out of the browser and the app redeeming the code. */
export const APP_CODE_SECONDS = 60;

const sha256 = (value: string) => createHash('sha256').update(value).digest();
/** The prefix keeps these rows apart from Better Auth's own verifications. */
const identifierOf = (code: string): string => `app-login:${sha256(code).toString('hex')}`;

/** Base64url of a SHA-256 hash (PKCE `S256`, RFC 7636). */
export const isChallenge = (value: string): boolean => /^[\w-]{43}$/.test(value);
const isVerifier = (value: string): boolean => /^[\w.~-]{43,128}$/.test(value);

export interface AppLoginStore {
  /** One-time code for the browser session `sessionId`, bound to the app's `challenge`. */
  create(sessionId: string, challenge: string): Promise<string>;
  /** The browser session behind the code, or null. A code is used up by the first attempt. */
  redeem(code: string, verifier: string): Promise<{ userId: string; createdAt: Date } | null>;
}

/** Codes live hashed in `auth_verification`; the regular maintenance removes expired ones. */
export function createAppLoginStore({ db, now }: { db: Db; now: () => Date }): AppLoginStore {
  return {
    async create(sessionId, challenge) {
      const code = randomBytes(32).toString('base64url');
      await db.insert(schema.authVerification).values({
        id: newId(),
        identifier: identifierOf(code),
        value: `${sessionId}.${challenge}`,
        expiresAt: new Date(now().getTime() + APP_CODE_SECONDS * 1000),
      });
      return code;
    },

    async redeem(code, verifier) {
      const [row] = await db
        .delete(schema.authVerification)
        .where(eq(schema.authVerification.identifier, identifierOf(code)))
        .returning();
      if (!row || row.expiresAt.getTime() <= now().getTime() || !isVerifier(verifier)) return null;
      const [sessionId = '', challenge = ''] = row.value.split('.');
      const expected = Buffer.from(challenge);
      const given = Buffer.from(sha256(verifier).toString('base64url'));
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      // Signed out in the meantime, on this or another device: then the code is worth nothing.
      const [session] = await db
        .select({ userId: schema.authSession.userId, createdAt: schema.authSession.createdAt })
        .from(schema.authSession)
        .where(and(eq(schema.authSession.id, sessionId), gt(schema.authSession.expiresAt, now())));
      return session ?? null;
    },
  };
}

/** `Set-Cookie` line with a session token, signed the way Better Auth signs its own. */
export async function signedSessionCookie(
  name: string,
  token: string,
  secret: string,
  secure: boolean,
): Promise<string> {
  const value = encodeURIComponent(`${token}.${await makeSignature(token, secret)}`);
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${String(SESSION_SECONDS)}${secure ? '; Secure' : ''}`;
}
