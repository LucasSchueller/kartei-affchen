import { CONNECTOR_SCOPES, ipRateKey, RULES, type AuthService, type AuthUser } from '@kartei/auth';
import { withUser, type Db } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { ipLimit } from '../auth/limits.js';
import { requestMeta } from '../auth/meta.js';
import { requireAccountHeader } from '../auth/require-account.js';
import { requireUser } from '../auth/require-user.js';
import { answer, invalid, noContent, parse } from '../auth/routes.js';
import { jsonBodyLimit } from '../security.js';
import { createConnectorMcp } from './mcp.js';
import { decideProposal, getProposal, listProposals } from './proposals.js';

export interface ConnectorRoutesOptions {
  db: Db;
  /** Origin of `BASE_URL`. */
  baseUrl: string;
  version: string;
  log: Logger;
  now?: () => Date;
}

/** Largest body of `/mcp`; room for 100 detailed cards. */
export const MCP_BODY_LIMIT = 1024 * 1024;
const SMALL_BODY_LIMIT = 16 * 1024;
const RESOURCE_METADATA = '/.well-known/oauth-protected-resource';

const param = z.string().max(4096).optional();
const paramsSchema = z.object({
  response_type: param,
  client_id: param,
  redirect_uri: param,
  scope: param,
  state: param,
  code_challenge: param,
  code_challenge_method: param,
  resource: param,
});
const authorizeSchema = z.strictObject({
  params: paramsSchema,
  scopes: z.array(z.enum(CONNECTOR_SCOPES)).min(1),
});
const decisionSchema = z.strictObject({
  status: z.enum(['accepted', 'rejected']),
  acceptedCount: z.number().int().min(0).max(1000),
});

type Ctx = Context<AppEnv>;
const userId = (c: Ctx): string => (c as unknown as { get(k: 'user'): AuthUser }).get('user').id;
const isUuid = (id: string): boolean => z.uuid().safeParse(id).success;

/** Connector for Claude (ADR 0026, docs/konnektor.md): OAuth, `/mcp` and the app's own API. */
export function connectorRoutes(auth: AuthService, o: ConnectorRoutesOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { connector } = auth;
  const { issuer, resource } = connector;

  // Discovery. The authorization endpoint is a page of the web app, which asks for consent.
  const protectedResource = {
    resource,
    authorization_servers: [issuer],
    scopes_supported: CONNECTOR_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Kartei-Äffchen',
  };
  app.get(RESOURCE_METADATA, (c) => c.json(protectedResource));
  app.get(`${RESOURCE_METADATA}/mcp`, (c) => c.json(protectedResource));
  app.get('/.well-known/oauth-authorization-server', (c) =>
    c.json({
      issuer,
      authorization_endpoint: `${issuer}/verbinden`,
      token_endpoint: `${issuer}/oauth/token`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...CONNECTOR_SCOPES, 'offline_access'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    }),
  );

  // Token endpoints. No cookies, so no CSRF; the code or token in the body is the credential.
  app.use('/oauth/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use('/oauth/*', ipLimit(auth, RULES.connectorTokenIp));
  app.use('/oauth/*', jsonBodyLimit(SMALL_BODY_LIMIT));

  /** Form fields; null for another content type or files instead of text. */
  const readForm = async (c: Ctx): Promise<Record<string, string> | null> => {
    const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/x-www-form-urlencoded') return null;
    return Object.fromEntries(new URLSearchParams(await c.req.text()));
  };

  app.post('/oauth/token', async (c) => {
    const form = await readForm(c);
    if (!form) return c.json({ error: 'invalid_request' }, 400);
    const res = await connector.token(form);
    if (res.ok) return c.json(res.tokens);
    return c.json({ error: res.error }, res.error === 'invalid_client' ? 401 : 400);
  });

  app.post('/oauth/revoke', async (c) => {
    const form = await readForm(c);
    if (form?.['token'] === undefined) return c.json({ error: 'invalid_request' }, 400);
    await connector.revokeToken(form['token']);
    return c.body(null, 200);
  });

  // MCP. Only a bearer token counts here, cookies are never looked at.
  const mcp = createConnectorMcp({ auth, ...o }, MCP_BODY_LIMIT);
  const challenge = (error?: string): string =>
    [
      `Bearer resource_metadata="${issuer}${RESOURCE_METADATA}/mcp"`,
      `scope="${CONNECTOR_SCOPES.join(' ')}"`,
      ...(error === undefined ? [] : [`error="${error}"`]),
    ].join(', ');
  const tooMany = (c: Ctx, seconds: number) => {
    c.header('Retry-After', String(seconds));
    return c.json({ error: 'rate_limited', retryAfterSeconds: seconds }, 429);
  };

  app.use('/mcp', jsonBodyLimit(MCP_BODY_LIMIT));
  app.all('/mcp', async (c) => {
    c.header('Cache-Control', 'no-store');
    // Claude calls from its servers, without `Origin`. A foreign web page has no business here
    // (DNS rebinding); a token would be needed anyway.
    const origin = c.req.header('origin');
    if (origin !== undefined && origin !== issuer && origin !== 'https://claude.ai') {
      return c.json({ error: 'forbidden_origin' }, 403);
    }
    const token = /^bearer +(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    if (token === undefined) {
      c.header('WWW-Authenticate', challenge());
      return c.json({ error: 'unauthorized' }, 401);
    }
    const identity = await connector.verify(token);
    if (!identity) {
      const bad = await auth.limiter.hit(RULES.connectorBadTokenIp, ipRateKey(c.get('clientIp')));
      if (!bad.allowed) return tooMany(c, bad.retryAfterSeconds);
      c.header('WWW-Authenticate', challenge('invalid_token'));
      return c.json({ error: 'invalid_token' }, 401);
    }
    const hit = await auth.limiter.hit(RULES.connectorUser, identity.userId);
    if (!hit.allowed) return tooMany(c, hit.retryAfterSeconds);
    // Older protocol versions allow a list of calls in one request. Claude does not send them, and
    // they would pass the limit above as a single request.
    let request = c.req.raw;
    if (c.req.method === 'POST') {
      const body = await c.req.text();
      if (body.trimStart().startsWith('[')) return c.json({ error: 'batch_not_supported' }, 400);
      request = new Request(request.url, { method: 'POST', headers: request.headers, body });
    }
    const res = await mcp.fetch(request, {
      authInfo: {
        // The tools never need the token, so it stays out of their reach.
        token: '',
        clientId: identity.clientId,
        scopes: identity.scopes,
        expiresAt: identity.expiresAt,
        extra: { userId: identity.userId, scopes: identity.scopes },
      },
    });
    const headers = new Headers(res.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(res.body, { status: res.status, headers });
  });

  // The app's own API: always with the session cookie, never with a connector token.
  app.use('/api/connector/*', jsonBodyLimit(SMALL_BODY_LIMIT));
  app.use('/api/connector/*', requireUser(auth));
  const limitAppUser: MiddlewareHandler<AppEnv> = async (c, next) => {
    const hit = await auth.limiter.hit(RULES.connectorAppUser, userId(c));
    return hit.allowed ? next() : tooMany(c, hit.retryAfterSeconds);
  };
  app.use('/api/connector/*', limitAppUser);

  app.get('/api/connector/connections', async (c) =>
    c.json({ url: resource, connections: await connector.list(userId(c)) }),
  );
  app.delete('/api/connector/connections/:id', async (c) => {
    const id = c.req.param('id');
    const gone = isUuid(id) && (await connector.disconnect(userId(c), id));
    return gone ? noContent(c) : c.json({ error: 'not_found' }, 404);
  });

  // The consent page names an account; the cookie may belong to another one by now.
  app.use('/api/connector/authorize', requireAccountHeader());
  app.use('/api/connector/authorize/*', requireAccountHeader());
  app.post('/api/connector/authorize/check', async (c) => {
    const params = await parse(c, paramsSchema);
    if (!params) return invalid(c);
    const checked = connector.check(params);
    if (!checked.ok) return c.json({ error: checked.error, redirectTo: checked.redirectTo }, 422);
    const { request } = checked;
    return c.json({
      client: { name: request.client.name, host: new URL(request.redirectUri).host },
      scopes: request.scopes,
      deniedTo: connector.denied(request),
    });
  });
  app.post('/api/connector/authorize', async (c) => {
    const body = await parse(c, authorizeSchema);
    if (!body) return invalid(c);
    return answer(
      c,
      await auth.connectorApprove(body.params, body.scopes, requestMeta(c)),
      (value) => c.json(value),
    );
  });

  // Proposals go into the local database of an account, so the account must match (like sync).
  app.use('/api/connector/proposals', requireAccountHeader());
  app.use('/api/connector/proposals/*', requireAccountHeader());
  app.get('/api/connector/proposals', async (c) =>
    c.json({ proposals: await withUser(o.db, userId(c), listProposals) }),
  );
  app.get('/api/connector/proposals/:id', async (c) => {
    const id = c.req.param('id');
    const found = isUuid(id) ? await withUser(o.db, userId(c), (tx) => getProposal(tx, id)) : null;
    return found ? c.json(found) : c.json({ error: 'not_found' }, 404);
  });
  app.post('/api/connector/proposals/:id/decision', async (c) => {
    const id = c.req.param('id');
    const body = await parse(c, decisionSchema);
    if (!body) return invalid(c);
    const res = isUuid(id)
      ? await withUser(o.db, userId(c), (tx) => decideProposal(tx, id, body))
      : 'not_found';
    if (res === 'ok') return noContent(c);
    return c.json({ error: res }, res === 'not_found' ? 404 : 409);
  });

  return app;
}
