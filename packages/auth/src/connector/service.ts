import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, isNull, lt, ne, notInArray, or } from 'drizzle-orm';
import { newId } from '@kartei/core';
import { schema, type Db, type Tx } from '@kartei/db';
import type { Logger } from '@kartei/log';
import {
  CONNECTOR_SCOPES,
  findClient,
  isConnectorScope,
  type ConnectorClient,
  type ConnectorScope,
} from './clients.js';

export const CODE_SECONDS = 60;
export const ACCESS_SECONDS = 60 * 60;
export const REFRESH_SECONDS = 60 * 24 * 60 * 60;
/** A replaced refresh token still works this long, for answers that got lost on the way. */
export const REFRESH_GRACE_SECONDS = 60;
/** Connections per user; the one unused for the longest time makes room. */
export const MAX_GRANTS = 10;
const LAST_USED_STEP_MS = 5 * 60 * 1000;

/** Query parameters of the authorization request, as the consent page passes them on. */
export interface AuthorizeParams {
  response_type?: string | undefined;
  client_id?: string | undefined;
  redirect_uri?: string | undefined;
  scope?: string | undefined;
  state?: string | undefined;
  code_challenge?: string | undefined;
  code_challenge_method?: string | undefined;
  resource?: string | undefined;
}

export type AuthorizeProblem =
  /** Unknown program or return address: never redirect, only show an error. */
  | 'invalid_client'
  | 'invalid_request'
  | 'unsupported_response_type'
  | 'invalid_scope'
  | 'invalid_target';

export interface AuthorizeRequest {
  client: ConnectorClient;
  redirectUri: string;
  scopes: ConnectorScope[];
  state: string | undefined;
  challenge: string;
}

export type AuthorizeCheck =
  | { ok: true; request: AuthorizeRequest }
  | { ok: false; error: AuthorizeProblem; redirectTo: string | null };

export type TokenError =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unsupported_grant_type'
  | 'invalid_target';

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export type TokenResult = { ok: true; tokens: TokenResponse } | { ok: false; error: TokenError };

export interface ConnectorIdentity {
  userId: string;
  grantId: string;
  clientId: string;
  scopes: ConnectorScope[];
  /** Seconds since the epoch. */
  expiresAt: number;
}

export interface ConnectionView {
  id: string;
  name: string;
  scopes: ConnectorScope[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface ConnectorService {
  /** Audience of all tokens: the exact address of the MCP endpoint. */
  readonly resource: string;
  readonly issuer: string;
  check(params: AuthorizeParams): AuthorizeCheck;
  /** Issues a code; the caller has checked the session. Null if no right is left. */
  approve(
    userId: string,
    request: AuthorizeRequest,
    scopes: readonly string[],
  ): Promise<string | null>;
  /** Where to send the browser after a refusal. */
  denied(request: AuthorizeRequest): string;
  token(form: Readonly<Record<string, string | undefined>>): Promise<TokenResult>;
  /** RFC 7009: ends the connection of the token; unknown tokens are no error. */
  revokeToken(token: string): Promise<void>;
  /** Identity behind an access token, or null (unknown, expired, connection ended). */
  verify(accessToken: string): Promise<ConnectorIdentity | null>;
  list(userId: string): Promise<ConnectionView[]>;
  disconnect(userId: string, id: string): Promise<boolean>;
  disconnectAll(userId: string): Promise<void>;
  /** Removes expired codes and tokens and connections without a usable token. */
  purge(tx: Tx): Promise<void>;
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const newSecret = (): string => randomBytes(32).toString('base64url');
/** 32 random bytes are 43 base64url characters; anything else is not ours. */
const plausible = (value: string | undefined): value is string =>
  value !== undefined && /^[A-Za-z0-9_-]{43}$/.test(value);

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const MAX_STATE = 2048;

function pkceMatches(verifier: string, challenge: string): boolean {
  const actual = createHash('sha256').update(verifier).digest();
  const expected = Buffer.from(challenge, 'base64url');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const parseScopes = (value: string): ConnectorScope[] =>
  CONNECTOR_SCOPES.filter((s) => value.split(' ').includes(s));

export function createConnectorService(o: {
  db: Db;
  baseUrl: string;
  now: () => Date;
  log: Logger;
  /** Called once a new connection is stored. */
  onConnected?: (userId: string) => void;
}): ConnectorService {
  const { db, now, log } = o;
  const issuer = new URL(o.baseUrl).origin;
  const resource = `${issuer}/mcp`;
  const inSeconds = (seconds: number): Date => new Date(now().getTime() + seconds * 1000);

  /** Return address with the answer; `iss` protects the client against mixed-up servers. */
  function redirect(
    uri: string,
    state: string | undefined,
    answer: Readonly<Record<string, string>>,
  ): string {
    const url = new URL(uri);
    for (const [key, value] of Object.entries(answer)) url.searchParams.set(key, value);
    if (state !== undefined) url.searchParams.set('state', state);
    url.searchParams.set('iss', issuer);
    return url.toString();
  }

  /** New token pair for a connection; the caller holds a lock where it matters. */
  async function issue(tx: Tx, grantId: string, scope: string): Promise<TokenResponse> {
    const access = newSecret();
    const refresh = newSecret();
    await tx.insert(schema.authConnectorToken).values([
      {
        tokenHash: sha256(access),
        grantId,
        kind: 'access',
        createdAt: now(),
        expiresAt: inSeconds(ACCESS_SECONDS),
      },
      {
        tokenHash: sha256(refresh),
        grantId,
        kind: 'refresh',
        createdAt: now(),
        expiresAt: inSeconds(REFRESH_SECONDS),
      },
    ]);
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
      scope,
    };
  }

  const dropGrant = async (tx: Pick<Db, 'delete'>, id: string): Promise<void> => {
    await tx.delete(schema.authConnectorGrant).where(eq(schema.authConnectorGrant.id, id));
  };

  /** Makes room so the user never has more than `MAX_GRANTS` connections. */
  async function evict(tx: Tx, userId: string): Promise<void> {
    const grants = await tx
      .select()
      .from(schema.authConnectorGrant)
      .where(eq(schema.authConnectorGrant.userId, userId));
    const used = (g: (typeof grants)[number]): number => (g.lastUsedAt ?? g.createdAt).getTime();
    const surplus = grants
      .sort((a, b) => used(b) - used(a))
      .slice(MAX_GRANTS - 1)
      .map((g) => g.id);
    if (surplus.length > 0) {
      await tx
        .delete(schema.authConnectorGrant)
        .where(inArray(schema.authConnectorGrant.id, surplus));
    }
  }

  async function redeemCode(
    client: ConnectorClient,
    form: Readonly<Record<string, string | undefined>>,
  ): Promise<TokenResult> {
    const { code, code_verifier: verifier } = form;
    if (code === undefined || verifier === undefined || !VERIFIER.test(verifier)) {
      return { ok: false, error: 'invalid_request' };
    }
    if (!plausible(code)) return { ok: false, error: 'invalid_grant' };
    let connected: string | null = null;
    const result = await db.transaction(async (tx): Promise<TokenResult> => {
      const codes = schema.authConnectorCode;
      // The row lock makes the code single use even for simultaneous requests.
      const [row] = await tx
        .select()
        .from(codes)
        .where(eq(codes.codeHash, sha256(code)))
        .for('update');
      if (!row || row.clientId !== client.id) return { ok: false, error: 'invalid_grant' };
      if (row.grantId !== null) {
        log.warn('connector.code_reused', { userId: row.userId });
        await dropGrant(tx, row.grantId);
        return { ok: false, error: 'invalid_grant' };
      }
      if (
        row.expiresAt.getTime() <= now().getTime() ||
        row.redirectUri !== form['redirect_uri'] ||
        !pkceMatches(verifier, row.challenge)
      ) {
        // One attempt only: a wrong verifier must not leave the code usable.
        await tx.delete(codes).where(eq(codes.codeHash, row.codeHash));
        return { ok: false, error: 'invalid_grant' };
      }
      await evict(tx, row.userId);
      const grantId = newId();
      await tx.insert(schema.authConnectorGrant).values({
        id: grantId,
        userId: row.userId,
        clientId: row.clientId,
        scope: row.scope,
        createdAt: now(),
      });
      await tx.update(codes).set({ grantId }).where(eq(codes.codeHash, row.codeHash));
      log.info('connector.connected', { userId: row.userId, grantId });
      connected = row.userId;
      return { ok: true, tokens: await issue(tx, grantId, row.scope) };
    });
    // After the commit, so nobody is told about a connection that does not exist.
    if (connected !== null) o.onConnected?.(connected);
    return result;
  }

  async function refresh(client: ConnectorClient, token: string | undefined): Promise<TokenResult> {
    if (token === undefined) return { ok: false, error: 'invalid_request' };
    if (!plausible(token)) return { ok: false, error: 'invalid_grant' };
    return db.transaction(async (tx): Promise<TokenResult> => {
      const tokens = schema.authConnectorToken;
      const grants = schema.authConnectorGrant;
      const presented = and(eq(tokens.tokenHash, sha256(token)), eq(tokens.kind, 'refresh'));
      const [found] = await tx.select({ grantId: tokens.grantId }).from(tokens).where(presented);
      if (!found) return { ok: false, error: 'invalid_grant' };
      // Always the connection first: requests with different tokens of it queue up here instead
      // of blocking each other. The token is read afterwards, its state may have changed.
      const [grant] = await tx
        .select()
        .from(grants)
        .where(eq(grants.id, found.grantId))
        .for('update');
      const [current] = await tx.select().from(tokens).where(presented);
      const row = grant && current ? { grant, token: current } : undefined;
      const t = now().getTime();
      if (!row || row.grant.clientId !== client.id || row.token.expiresAt.getTime() <= t) {
        return { ok: false, error: 'invalid_grant' };
      }
      const replaced = row.token.replacedAt?.getTime();
      if (replaced !== undefined && t - replaced > REFRESH_GRACE_SECONDS * 1000) {
        // An old token after the change: someone else has a copy. End the whole connection.
        log.warn('connector.refresh_reused', { userId: row.grant.userId, grantId: row.grant.id });
        await dropGrant(tx, row.grant.id);
        return { ok: false, error: 'invalid_grant' };
      }
      if (replaced === undefined) {
        await tx
          .update(tokens)
          .set({ replacedAt: now() })
          .where(eq(tokens.tokenHash, row.token.tokenHash));
      } else {
        // The first answer got lost, or someone else has it: only the newest pair stays valid.
        // Displaced refresh tokens are kept as replaced long ago. If one still turns up, two
        // parties hold tokens, and its use ends the connection for both.
        const others = and(
          eq(tokens.grantId, row.grant.id),
          ne(tokens.tokenHash, row.token.tokenHash),
        );
        await tx.delete(tokens).where(and(others, eq(tokens.kind, 'access')));
        await tx
          .update(tokens)
          .set({ replacedAt: new Date(0) })
          .where(and(others, eq(tokens.kind, 'refresh')));
      }
      await tx
        .delete(tokens)
        .where(and(eq(tokens.grantId, row.grant.id), lt(tokens.expiresAt, now())));
      return { ok: true, tokens: await issue(tx, row.grant.id, row.grant.scope) };
    });
  }

  return {
    issuer,
    resource,

    check(params) {
      const client = findClient(params.client_id);
      const redirectUri = params.redirect_uri;
      if (!client || redirectUri === undefined || !client.redirectUris.includes(redirectUri)) {
        return { ok: false, error: 'invalid_client', redirectTo: null };
      }
      const { state } = params;
      const problem = (error: AuthorizeProblem): AuthorizeCheck => ({
        ok: false,
        error,
        redirectTo: redirect(redirectUri, state, { error }),
      });
      if (state !== undefined && state.length > MAX_STATE) {
        return { ok: false, error: 'invalid_request', redirectTo: null };
      }
      if (params.response_type !== 'code') return problem('unsupported_response_type');
      const challenge = params.code_challenge;
      if (
        challenge === undefined ||
        !CHALLENGE.test(challenge) ||
        params.code_challenge_method !== 'S256'
      ) {
        return problem('invalid_request');
      }
      if (params.resource !== undefined && params.resource !== resource) {
        return problem('invalid_target');
      }
      // Without `scope` the full set is meant; the user can still untick rights.
      const wanted = (params.scope ?? '').split(' ').filter((s) => s !== '');
      const scopes = wanted.length === 0 ? [...CONNECTOR_SCOPES] : wanted.filter(isConnectorScope);
      if (scopes.length === 0) return problem('invalid_scope');
      return {
        ok: true,
        request: { client, redirectUri, scopes: [...new Set(scopes)], state, challenge },
      };
    },

    async approve(userId, request, chosen) {
      const scopes = request.scopes.filter((s) => chosen.includes(s));
      if (scopes.length === 0) return null;
      const code = newSecret();
      await db.insert(schema.authConnectorCode).values({
        codeHash: sha256(code),
        userId,
        clientId: request.client.id,
        redirectUri: request.redirectUri,
        scope: scopes.join(' '),
        challenge: request.challenge,
        expiresAt: inSeconds(CODE_SECONDS),
      });
      return redirect(request.redirectUri, request.state, { code });
    },

    denied: (request) => redirect(request.redirectUri, request.state, { error: 'access_denied' }),

    async token(form) {
      const client = findClient(form['client_id']);
      if (!client) return { ok: false, error: 'invalid_client' };
      if (form['resource'] !== undefined && form['resource'] !== resource) {
        return { ok: false, error: 'invalid_target' };
      }
      if (form['grant_type'] === 'authorization_code') return redeemCode(client, form);
      if (form['grant_type'] === 'refresh_token') return refresh(client, form['refresh_token']);
      return { ok: false, error: 'unsupported_grant_type' };
    },

    async revokeToken(token) {
      if (!plausible(token)) return;
      const [row] = await db
        .select({ grantId: schema.authConnectorToken.grantId })
        .from(schema.authConnectorToken)
        .where(eq(schema.authConnectorToken.tokenHash, sha256(token)));
      if (row) await dropGrant(db, row.grantId);
    },

    async verify(accessToken) {
      if (!plausible(accessToken)) return null;
      const tokens = schema.authConnectorToken;
      const grants = schema.authConnectorGrant;
      const [row] = await db
        .select({ expiresAt: tokens.expiresAt, grant: grants })
        .from(tokens)
        .innerJoin(grants, eq(grants.id, tokens.grantId))
        .where(and(eq(tokens.tokenHash, sha256(accessToken)), eq(tokens.kind, 'access')));
      const t = now();
      if (!row || row.expiresAt.getTime() <= t.getTime()) return null;
      const { grant } = row;
      // A client removed from the list loses access at once.
      if (!findClient(grant.clientId)) return null;
      const stale = new Date(t.getTime() - LAST_USED_STEP_MS);
      if (grant.lastUsedAt === null || grant.lastUsedAt < stale) {
        await db
          .update(grants)
          .set({ lastUsedAt: t })
          .where(
            and(
              eq(grants.id, grant.id),
              or(isNull(grants.lastUsedAt), lt(grants.lastUsedAt, stale)),
            ),
          );
      }
      return {
        userId: grant.userId,
        grantId: grant.id,
        clientId: grant.clientId,
        scopes: parseScopes(grant.scope),
        expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
      };
    },

    async list(userId) {
      const rows = await db
        .select()
        .from(schema.authConnectorGrant)
        .where(eq(schema.authConnectorGrant.userId, userId))
        .orderBy(desc(schema.authConnectorGrant.createdAt));
      return rows.map((r) => ({
        id: r.id,
        name: findClient(r.clientId)?.name ?? r.clientId,
        scopes: parseScopes(r.scope),
        createdAt: r.createdAt.toISOString(),
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      }));
    },

    async disconnect(userId, id) {
      const gone = await db
        .delete(schema.authConnectorGrant)
        .where(
          and(eq(schema.authConnectorGrant.id, id), eq(schema.authConnectorGrant.userId, userId)),
        )
        .returning({ id: schema.authConnectorGrant.id });
      if (gone.length > 0) log.info('connector.disconnected', { userId, grantId: id });
      return gone.length > 0;
    },

    async disconnectAll(userId) {
      // Open codes too: one issued a moment ago must not become a connection afterwards.
      await db.delete(schema.authConnectorCode).where(eq(schema.authConnectorCode.userId, userId));
      await db
        .delete(schema.authConnectorGrant)
        .where(eq(schema.authConnectorGrant.userId, userId));
    },

    async purge(tx) {
      const t = now();
      // Redeemed codes stay for a day so a late second attempt is still noticed.
      const dayAgo = new Date(t.getTime() - 24 * 60 * 60 * 1000);
      await tx
        .delete(schema.authConnectorCode)
        .where(lt(schema.authConnectorCode.expiresAt, dayAgo));
      await tx.delete(schema.authConnectorToken).where(lt(schema.authConnectorToken.expiresAt, t));
      const live = tx
        .select({ id: schema.authConnectorToken.grantId })
        .from(schema.authConnectorToken);
      await tx
        .delete(schema.authConnectorGrant)
        .where(notInArray(schema.authConnectorGrant.id, live));
    },
  };
}
