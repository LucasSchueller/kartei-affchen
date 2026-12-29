import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ACCESS_SECONDS, CONNECTOR_CLIENTS, REFRESH_GRACE_SECONDS, RULES } from '@kartei/auth';
import { ProposalPayloadSchema } from '@kartei/connector';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BASE, createHarness, PASSWORD, type Harness } from '../auth/harness.testing.js';
import { createServerLogger } from '../logging.js';
import { MAX_OPEN_PROPOSALS, purgeDecidedProposals } from './proposals.js';
import { connectorRoutes } from './routes.js';

const CLIENT = CONNECTOR_CLIENTS[0]!;
const REDIRECT = CLIENT.redirectUris[0]!;
const MCP = `${BASE}/mcp`;
const ALL = ['cards:read', 'cards:propose'];

let h: Harness;
let alice: { id: string; cookie: string };
let bob: { id: string; cookie: string };

const mails: Array<{ to: string; subject: string }> = [];
let mailFails = false;

beforeAll(async () => {
  h = await createHarness({
    mail: {
      enabled: true,
      send: (m) => {
        mails.push({ to: m.to, subject: m.subject });
        return mailFails ? Promise.reject(new Error('smtp down')) : Promise.resolve();
      },
    },
    configure: (a, { auth, db }) => {
      a.route(
        '/',
        connectorRoutes(auth, {
          db,
          baseUrl: BASE,
          version: 'test',
          log: createServerLogger('debug', (line) => h.logs.push(line)),
        }),
      );
    },
  });
  alice = await h.newAccount('alice@example.org');
  bob = await h.newAccount('bob@example.org');
});
afterAll(() => h.close());
afterEach(async () => {
  h.clock.offsetMs = 0;
  await h.owner.pool.query('DELETE FROM auth_rate_limit');
});

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const authorizeParams = (challenge: string, more: Record<string, string | undefined> = {}) => ({
  response_type: 'code',
  client_id: CLIENT.id,
  redirect_uri: REDIRECT,
  scope: ALL.join(' '),
  state: 'state-1',
  code_challenge: challenge,
  code_challenge_method: 'S256',
  resource: MCP,
  ...more,
});

async function consent(cookie: string, scopes = ALL) {
  const me = await h.call('GET', '/api/auth/me', { cookie });
  const { verifier, challenge } = pkce();
  const res = await h.call('POST', '/api/connector/authorize', {
    cookie,
    account: (me.json['user'] as { id: string }).id,
    body: { params: authorizeParams(challenge), scopes },
  });
  expect(res.status, res.text).toBe(200);
  const url = new URL(res.json['redirectTo'] as string);
  return { url, verifier, code: url.searchParams.get('code')! };
}

const form = (path: string, fields: Record<string, string>) =>
  h.call('POST', path, {
    raw: new URLSearchParams(fields).toString(),
    contentType: 'application/x-www-form-urlencoded',
    origin: null,
  });
const redeem = (code: string, verifier: string, more: Record<string, string> = {}) =>
  form('/oauth/token', {
    grant_type: 'authorization_code',
    client_id: CLIENT.id,
    redirect_uri: REDIRECT,
    code,
    code_verifier: verifier,
    resource: MCP,
    ...more,
  });
const refresh = (token: string) =>
  form('/oauth/token', {
    grant_type: 'refresh_token',
    client_id: CLIENT.id,
    refresh_token: token,
  });

async function connect(cookie: string, scopes = ALL) {
  const { code, verifier } = await consent(cookie, scopes);
  const res = await redeem(code, verifier);
  expect(res.status, res.text).toBe(200);
  return {
    access: res.json['access_token'] as string,
    refresh: res.json['refresh_token'] as string,
  };
}

const rawMcp = (token: string | null, headers: Record<string, string> = {}, body?: string) =>
  h.app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });

async function client(token: string, mode: 'legacy' | { pin: string } = 'legacy') {
  const c = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(MCP), {
      fetch: async (url, init) => h.app.request(new Request(url, init)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return c;
}

async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const c = await client(token);
  const res = await c.callTool({ name, arguments: args });
  const text = (res.content as Array<{ text: string }>)[0]!.text;
  return {
    isError: res.isError === true,
    text,
    json: (text.startsWith('{') ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

const T = '2026-01-01T10:00:00.000Z';
const stamps = { createdAt: T, updatedAt: T, deletedAt: null };
async function record(userId: string, tbl: string, data: { id: string } & object) {
  await h.owner.pool.query(
    `INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq)
     VALUES ($1, $2, $3, $4, '{}', nextval('sync_seq'))`,
    [userId, tbl, data.id, JSON.stringify(data)],
  );
}
const deck = (id: string, name: string, parentId: string | null = null) => ({
  id,
  parentId,
  name,
  position: 'a0',
  presetId: null,
  archived: false,
  ...stamps,
});
const note = (id: string, deckId: string, front: string, back: string, more: object = {}) => ({
  id,
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front, back, reverse: false },
  tags: ['bio'],
  tier: 'kern',
  sources: [],
  annotation: 'my-private-thought',
  ...stamps,
  ...more,
});
const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
async function log(userId: string, cardId: string, at: string, rating: 1 | 3) {
  const id = randomUUID();
  const state = { state: 2, stability: 30, lapses: rating === 1 ? 2 : 0, due: at };
  const data = {
    id,
    cardId,
    at,
    rating,
    kind: 'review',
    mode: 'scheduled',
    countedForFsrs: true,
    fsrsBefore: state,
    fsrsAfter: state,
    scheduler: { timezone: 'Europe/Berlin' },
  };
  await h.owner.pool.query(
    `INSERT INTO sync_review_log (user_id, id, card_id, data, server_seq)
     VALUES ($1, $2, $3, $4, nextval('sync_seq'))`,
    [userId, id, cardId, JSON.stringify(data)],
  );
}

describe('discovery', () => {
  it('points an unauthenticated client to the metadata, which matches the address exactly', async () => {
    const res = await rawMcp(null);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="cards:read cards:propose"`,
    );
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const meta = await h.call('GET', path);
      expect(meta.json).toMatchObject({ resource: MCP, authorization_servers: [BASE] });
    }
    const as = await h.call('GET', '/.well-known/oauth-authorization-server');
    expect(as.json).toMatchObject({
      issuer: BASE,
      authorization_endpoint: `${BASE}/verbinden`,
      token_endpoint: `${BASE}/oauth/token`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
    });
    expect(as.json).not.toHaveProperty('registration_endpoint');
  });
});

describe('consent', () => {
  const check = (more: Record<string, string | undefined>) =>
    h.call('POST', '/api/connector/authorize/check', {
      cookie: alice.cookie,
      account: alice.id,
      body: authorizeParams(pkce().challenge, more),
    });

  it('tells who asks for what', async () => {
    const res = await check({});
    expect(res.json).toMatchObject({ client: { name: 'Claude', host: 'claude.ai' }, scopes: ALL });
    const denied = new URL(res.json['deniedTo'] as string);
    expect(denied.origin + denied.pathname).toBe(REDIRECT);
    expect(Object.fromEntries(denied.searchParams)).toEqual({
      error: 'access_denied',
      state: 'state-1',
      iss: BASE,
    });
  });

  it('never sends the browser to an unknown program or address', async () => {
    for (const more of [
      { client_id: 'https://evil.example/client' },
      { client_id: undefined },
      { redirect_uri: 'https://evil.example/cb' },
      { redirect_uri: `${REDIRECT}/../x` },
      { redirect_uri: `${REDIRECT}?x=1` },
      { redirect_uri: undefined },
    ]) {
      const res = await check(more);
      expect(res.status).toBe(422);
      expect(res.json).toEqual({ error: 'invalid_client', redirectTo: null });
    }
  });

  it('refuses requests without PKCE S256, for another resource or without a known right', async () => {
    const cases: Array<[Record<string, string | undefined>, string]> = [
      [{ code_challenge: undefined }, 'invalid_request'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
      [{ scope: 'admin' }, 'invalid_scope'],
    ];
    for (const [more, error] of cases) {
      const res = await check(more);
      expect(res.json['error']).toBe(error);
      const back = new URL(res.json['redirectTo'] as string);
      expect(back.searchParams.get('error')).toBe(error);
    }
  });

  it('needs a session, the own origin and a fresh sign-in', async () => {
    const body = { params: authorizeParams(pkce().challenge), scopes: ALL };
    const path = '/api/connector/authorize';
    expect((await h.call('POST', path, { body })).status).toBe(401);
    const foreign = { cookie: alice.cookie, body, origin: 'https://evil.example' };
    expect((await h.call('POST', path, foreign)).status).toBe(403);
    h.clock.offsetMs = 11 * 60_000;
    const old = await h.call('POST', path, { cookie: alice.cookie, account: alice.id, body });
    expect(old).toMatchObject({ status: 403, json: { error: 'REAUTH_REQUIRED' } });
  });

  it('connects only the account the page shows, not whoever owns the cookie by now', async () => {
    const body = { params: authorizeParams(pkce().challenge), scopes: ALL };
    const path = '/api/connector/authorize';
    const switched = await h.call('POST', path, { cookie: bob.cookie, account: alice.id, body });
    expect(switched).toMatchObject({ status: 409, json: { error: 'accountMismatch' } });
    expect((await h.call('POST', path, { cookie: bob.cookie, body })).status).toBe(400);
  });

  it('returns code, state and issuer to Claude and nothing else', async () => {
    const { url } = await consent(alice.cookie);
    expect(url.origin + url.pathname).toBe(REDIRECT);
    expect([...url.searchParams.keys()].sort()).toEqual(['code', 'iss', 'state']);
    expect(url.searchParams.get('iss')).toBe(BASE);
  });
});

describe('tokens', () => {
  it('stores neither codes nor tokens in clear text', async () => {
    const { code, verifier } = await consent(alice.cookie);
    const res = await redeem(code, verifier);
    expect(res.json).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: ALL.join(' '),
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const secrets = [code, res.json['access_token'], res.json['refresh_token']] as string[];
    const dump = await h.owner.pool.query(
      `SELECT (SELECT json_agg(c) FROM auth_connector_code c)::text AS c,
              (SELECT json_agg(t) FROM auth_connector_token t)::text AS t`,
    );
    for (const s of secrets) {
      expect(JSON.stringify(dump.rows)).not.toContain(s);
      expect(h.logs.join('\n')).not.toContain(s);
    }
  });

  it('accepts a code only with the right verifier, address, client and in time', async () => {
    const attempts: Array<(c: { code: string; verifier: string }) => ReturnType<typeof redeem>> = [
      ({ code }) => redeem(code, pkce().verifier),
      ({ code, verifier }) => redeem(code, verifier, { redirect_uri: 'https://claude.ai/other' }),
      ({ code, verifier }) => {
        h.clock.offsetMs = 61_000;
        return redeem(code, verifier);
      },
    ];
    for (const attempt of attempts) {
      const c = await consent(alice.cookie);
      expect(await attempt(c)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } });
      h.clock.offsetMs = 0;
      // One attempt only: the right verifier comes too late.
      expect((await redeem(c.code, c.verifier)).json).toEqual({ error: 'invalid_grant' });
    }
    const c = await consent(alice.cookie);
    expect(await redeem(c.code, c.verifier, { client_id: 'https://evil.example' })).toMatchObject({
      status: 401,
      json: { error: 'invalid_client' },
    });
    const other = await redeem(c.code, c.verifier, { resource: 'https://other.example/mcp' });
    expect(other.json).toEqual({ error: 'invalid_target' });
  });

  it('ends the connection when a code is used twice', async () => {
    const { code, verifier } = await consent(alice.cookie);
    const first = await redeem(code, verifier);
    expect((await rawMcp(first.json['access_token'] as string)).status).toBe(200);
    expect((await redeem(code, verifier)).json).toEqual({ error: 'invalid_grant' });
    expect((await rawMcp(first.json['access_token'] as string)).status).toBe(401);
  });

  it('hands out one connection for simultaneous attempts with one code', async () => {
    const { code, verifier } = await consent(alice.cookie);
    const res = await Promise.all([redeem(code, verifier), redeem(code, verifier)]);
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('sends one notice mail per new connection, none for a failed or renewed one', async () => {
    mails.length = 0;
    const { code } = await consent(alice.cookie);
    expect((await redeem(code, 'x'.repeat(43))).status).toBe(400);
    const t = await connect(alice.cookie);
    expect((await refresh(t.refresh)).status).toBe(200);
    await vi.waitFor(() => {
      expect(mails).toHaveLength(1);
    });
    expect(mails[0]).toEqual({ to: 'alice@example.org', subject: 'Claude verbunden' });
  });

  it('connects even if the notice mail fails', async () => {
    mails.length = 0;
    mailFails = true;
    try {
      const t = await connect(alice.cookie);
      await vi.waitFor(() => {
        expect(mails).toHaveLength(1);
      });
      expect((await rawMcp(t.access)).status).toBe(200);
    } finally {
      mailFails = false;
    }
  });

  it('ends the connection when a displaced token turns up, so a copy cannot take over', async () => {
    const first = await connect(alice.cookie);
    const real = await refresh(first.refresh);
    const copy = await refresh(first.refresh);
    expect(copy.status).toBe(200);
    expect((await refresh(real.json['refresh_token'] as string)).json).toEqual({
      error: 'invalid_grant',
    });
    expect((await rawMcp(copy.json['access_token'] as string)).status).toBe(401);
    expect((await refresh(copy.json['refresh_token'] as string)).status).toBe(400);
  });

  it('answers simultaneous renewals with the old and the new token without a deadlock', async () => {
    for (let i = 0; i < 15; i++) {
      const first = await connect(alice.cookie);
      const second = await refresh(first.refresh);
      const res = await Promise.all([
        refresh(first.refresh),
        refresh(second.json['refresh_token'] as string),
      ]);
      for (const r of res) expect([200, 400]).toContain(r.status);
    }
  });

  it('changes the refresh token on every use, forgives a lost answer, punishes a copy', async () => {
    const first = await connect(alice.cookie);
    const second = await refresh(first.refresh);
    expect(second.status).toBe(200);
    expect(second.json['refresh_token']).not.toBe(first.refresh);
    // The answer got lost, Claude asks again right away.
    const again = await refresh(first.refresh);
    expect(again.status).toBe(200);
    // Only one pair lives on, otherwise a copy could be used unnoticed next to the real one.
    expect((await rawMcp(second.json['access_token'] as string)).status).toBe(401);
    expect((await rawMcp(again.json['access_token'] as string)).status).toBe(200);
    h.clock.offsetMs = (REFRESH_GRACE_SECONDS + 1) * 1000;
    expect((await refresh(first.refresh)).json).toEqual({ error: 'invalid_grant' });
    expect((await refresh(again.json['refresh_token'] as string)).json).toEqual({
      error: 'invalid_grant',
    });
    expect((await rawMcp(again.json['access_token'] as string)).status).toBe(401);
  });

  it('lets access tokens expire and does not mix up the kinds', async () => {
    const t = await connect(alice.cookie);
    expect((await rawMcp(t.refresh)).status).toBe(401);
    expect((await refresh(t.access)).json).toEqual({ error: 'invalid_grant' });
    h.clock.offsetMs = (ACCESS_SECONDS + 1) * 1000;
    const res = await rawMcp(t.access);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('takes form data only', async () => {
    const res = await h.call('POST', '/oauth/token', { body: { grant_type: 'refresh_token' } });
    expect(res).toMatchObject({ status: 400, json: { error: 'invalid_request' } });
    expect(
      (await form('/oauth/token', { client_id: CLIENT.id, grant_type: 'password' })).json,
    ).toEqual({ error: 'unsupported_grant_type' });
  });
});

describe('ending a connection', () => {
  const connections = async (cookie: string) =>
    (await h.call('GET', '/api/connector/connections', { cookie })).json['connections'] as Array<{
      id: string;
      scopes: string[];
    }>;

  it('works from the settings, only for the own account, at once', async () => {
    const user = await h.newAccount('revoke@example.org');
    const t = await connect(user.cookie, ['cards:read']);
    const [conn] = await connections(user.cookie);
    expect(conn).toMatchObject({ name: 'Claude', scopes: ['cards:read'] });
    const path = `/api/connector/connections/${conn!.id}`;
    expect((await h.call('DELETE', path, { cookie: bob.cookie })).status).toBe(404);
    expect((await rawMcp(t.access)).status).toBe(200);
    expect((await h.call('DELETE', path, { cookie: user.cookie })).status).toBe(204);
    expect((await rawMcp(t.access)).status).toBe(401);
    expect((await refresh(t.refresh)).json).toEqual({ error: 'invalid_grant' });
  });

  it('works through the revocation endpoint', async () => {
    const t = await connect(alice.cookie);
    expect((await form('/oauth/revoke', { token: t.refresh })).status).toBe(200);
    expect((await rawMcp(t.access)).status).toBe(401);
    expect((await form('/oauth/revoke', { token: 'unknown' })).status).toBe(200);
  });

  it('happens with a password change, a reset, signing out everywhere and deleting', async () => {
    const steps: Array<(u: { id: string; cookie: string }, email: string) => Promise<unknown>> = [
      (u) =>
        h.call('POST', '/api/auth/password/change', {
          cookie: u.cookie,
          body: { currentPassword: PASSWORD, newPassword: 'another long passphrase' },
        }),
      async (_u, email) => {
        const link = await h.auth.createResetLink(email);
        const token = new URL(link!).hash.replace('#t=', '');
        const res = await h.auth.resetPassword({ token, newPassword: 'another long passphrase' });
        expect(res.ok).toBe(true);
      },
      (u) =>
        h.call('POST', '/api/auth/sessions/revoke-all', {
          cookie: u.cookie,
          body: { includeCurrent: true },
        }),
      (u) => h.auth.admin.revokeUserSessions(u.id, null),
      (u) =>
        h.auth.deleteAccount(PASSWORD, { clientIp: '1.2.3.4', userAgent: null, cookie: u.cookie }),
    ];
    for (const [i, step] of steps.entries()) {
      const email = `end${String(i)}@example.org`;
      const user = await h.newAccount(email);
      const t = await connect(user.cookie);
      const pending = await consent(user.cookie);
      expect((await rawMcp(t.access)).status).toBe(200);
      await step(user, email);
      expect((await rawMcp(t.access)).status, `step ${String(i)}`).toBe(401);
      expect((await redeem(pending.code, pending.verifier)).status, `step ${String(i)}`).toBe(400);
    }
  });
});

describe('/mcp access', () => {
  it('ignores the session cookie and foreign origins', async () => {
    expect((await rawMcp(null, { cookie: alice.cookie })).status).toBe(401);
    const { access } = await connect(alice.cookie);
    expect((await rawMcp(access, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await rawMcp(access, { origin: 'https://claude.ai' })).status).toBe(200);
  });

  it('is no key for the rest of the API', async () => {
    const { access } = await connect(alice.cookie);
    for (const path of ['/api/connector/connections', '/api/connector/proposals', '/api/auth/me']) {
      const res = await h.app.request(path, { headers: { authorization: `Bearer ${access}` } });
      const body = (await res.json()) as { user?: unknown };
      expect(res.status === 401 || body.user === null, path).toBe(true);
    }
  });

  it('limits requests per user, wrong tokens per address and the size of a request', async () => {
    const { access } = await connect(alice.cookie);
    const big = await rawMcp(access, {}, JSON.stringify({ x: 'a'.repeat(1_100_000) }));
    expect(big.status).toBe(413);
    let last = 200;
    for (let i = 0; i < RULES.connectorUser.limit + 1; i += 1) last = (await rawMcp(access)).status;
    expect(last).toBe(429);
    const { access: other } = await connect(bob.cookie);
    expect((await rawMcp(other)).status).toBe(200);
    for (let i = 0; i < RULES.connectorBadTokenIp.limit + 1; i += 1) {
      last = (await rawMcp('x'.repeat(43))).status;
    }
    expect(last).toBe(429);
    // Everyone using Claude shares its addresses: a valid token still works.
    expect((await rawMcp(other)).status).toBe(200);
  });
});

describe('tools', () => {
  const D = { bio: randomUUID(), cells: randomUUID(), secret: randomUUID() };
  const N = { weak: randomUUID(), good: randomUUID(), gone: randomUUID() };
  const C = { weak: randomUUID(), good: randomUUID() };
  let read: string;
  let both: string;

  beforeAll(async () => {
    await record(alice.id, 'decks', deck(D.bio, 'Biology'));
    await record(alice.id, 'decks', deck(D.cells, 'Cells', D.bio));
    await record(alice.id, 'notes', note(N.weak, D.cells, 'What is 100% ATP?', 'Energy'));
    await record(alice.id, 'notes', note(N.good, D.bio, 'Largest organ?', 'Skin'));
    await record(alice.id, 'cards', { id: C.weak, noteId: N.weak, suspended: false } as never);
    await record(alice.id, 'cards', { id: C.good, noteId: N.good, suspended: false } as never);
    for (const [i, rating] of ([1, 1, 1, 3] as const).entries()) {
      await log(alice.id, C.weak, daysAgo(9 - i), rating === 3 ? 3 : 1);
      await log(alice.id, C.good, daysAgo(9 - i), 3);
    }
    await record(bob.id, 'decks', deck(D.secret, 'Bobs deck'));
    await record(bob.id, 'notes', note(N.gone, D.secret, 'Bobs question', 'Bobs answer'));
    read = (await connect(alice.cookie, ['cards:read'])).access;
    both = (await connect(alice.cookie)).access;
  });

  it('serves both protocol generations and lists only what the rights allow', async () => {
    for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
      const names = async (token: string) =>
        (await (await client(token, mode)).listTools()).tools.map((t) => t.name);
      const reading = ['list_decks', 'search_cards', 'weakest_cards', 'study_overview'];
      expect(await names(read)).toEqual(reading);
      expect(await names(both)).toEqual([...reading, 'propose_cards', 'list_proposals']);
    }
    const c = await client(read);
    const refused = await c
      .callTool({ name: 'propose_cards', arguments: { title: 'x', cards: [] } })
      .then(
        (r) => r.isError,
        () => true,
      );
    expect(refused).toBe(true);
  });

  it('reads decks, cards and learning state of the own account only', async () => {
    expect((await tool(both, 'list_decks')).json).toEqual({
      decks: [
        { id: D.bio, path: 'Biology', notes: 1 },
        { id: D.cells, path: 'Biology / Cells', notes: 1 },
      ],
    });
    const all = await tool(both, 'search_cards');
    expect(all.text).toContain('Largest organ?');
    expect(all.text).not.toMatch(/Bob|my-private-thought/);
    const found = await tool(both, 'search_cards', { query: '100%' });
    expect(found.json).toEqual({
      notes: [
        {
          id: N.weak,
          type: 'basic',
          tags: ['bio'],
          front: 'What is 100% ATP?',
          back: 'Energy',
          deck: 'Biology / Cells',
        },
      ],
    });
    // Field names and private annotations are not searched.
    expect((await tool(both, 'search_cards', { query: 'front' })).json).toEqual({ notes: [] });
    expect((await tool(both, 'search_cards', { query: 'private' })).json).toEqual({ notes: [] });
    expect(await tool(both, 'search_cards', { deck_id: D.secret })).toMatchObject({
      isError: true,
    });
  });

  it('finds the weakest cards and sums up the learning state', async () => {
    const weak = await tool(both, 'weakest_cards', { deck_id: D.bio });
    expect(weak.json).toEqual({
      cards: [
        {
          front: 'What is 100% ATP?',
          back: 'Energy',
          deck: 'Biology / Cells',
          answers: 4,
          failed: 3,
          failRatePercent: 75,
          lapses: 0,
        },
      ],
    });
    expect((await tool(both, 'study_overview')).json).toMatchObject({
      answersLast30Days: 8,
      cards: { new: 0, working: 0, consolidated: 2 },
      dueToday: 2,
    });
    const own = await connect(bob.cookie);
    expect((await tool(own.access, 'weakest_cards')).json).toMatchObject({ cards: [] });
  });

  it('answers a broken card with a plain message, without SQL', async () => {
    const res = await tool(both, 'propose_cards', {
      title: 'NUL',
      cards: [{ type: 'basic', front: 'a\u0000b', back: 'c' }],
    });
    expect(res.isError).toBe(true);
    expect(res.text).not.toMatch(/insert|connector_proposal/i);
  });

  it('puts cards into a proposal, never into the synced data', async () => {
    const snapshot = async () =>
      (
        await h.owner.pool.query<{ r: string | null; l: string | null }>(
          `SELECT (SELECT json_agg(r ORDER BY id) FROM sync_record r)::text AS r,
                  (SELECT json_agg(l ORDER BY id) FROM sync_review_log l)::text AS l`,
        )
      ).rows;
    const before = await snapshot();
    const res = await tool(both, 'propose_cards', {
      title: 'Enzymes',
      new_deck_name: 'Enzymes',
      parent_deck_id: D.bio,
      sources: [{ short: 'BIO', title: 'Biology', url: 'https://example.org/bio' }],
      cards: [
        { type: 'basic', front: 'Q', back: 'A', sources: [{ source: 'BIO', page: '7' }] },
        { type: 'cloze', text: '{{c1::a}} and {{c2::b}}', tags: ['x'] },
      ],
    });
    expect(res.json).toMatchObject({ status: 'open', notes: 2, cards: 3 });
    const id = String(res.json['proposal_id']);
    expect(res.json['review_url']).toBe(`${BASE}/vorschlaege/${id}`);
    expect(await snapshot()).toEqual(before);

    const account = (
      u: { id: string; cookie: string },
      method: string,
      path: string,
      body?: object,
    ) =>
      h.app.request(`/api/connector/proposals${path}`, {
        method,
        headers: {
          cookie: u.cookie,
          origin: BASE,
          'x-sync-account': u.id,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const detail = (await (await account(alice, 'GET', `/${id}`)).json()) as { payload: unknown };
    const payload = ProposalPayloadSchema.parse(detail.payload);
    expect(payload.deck).toMatchObject({ kind: 'new', name: 'Enzymes', parentId: D.bio });
    expect(payload.sources).toMatchObject([{ short: 'BIO', url: 'https://example.org/bio' }]);
    expect(payload.notes[0]!.sources).toEqual([{ sourceId: payload.sources![0]!.id, page: '7' }]);

    // Another account neither sees nor decides it, and the wrong tab is refused.
    expect((await account(bob, 'GET', `/${id}`)).status).toBe(404);
    const accept = { status: 'accepted', acceptedCount: 2 };
    expect((await account(bob, 'POST', `/${id}/decision`, accept)).status).toBe(404);
    expect((await account({ ...alice, id: bob.id }, 'GET', `/${id}`)).status).toBe(409);

    expect((await account(alice, 'POST', `/${id}/decision`, accept)).status).toBe(204);
    const again = await account(alice, 'POST', `/${id}/decision`, {
      status: 'rejected',
      acceptedCount: 0,
    });
    expect(again.status).toBe(409);
    const list = await tool(both, 'list_proposals');
    expect(list.text).toContain('"status":"accepted"');
    expect((await tool((await connect(bob.cookie)).access, 'list_proposals')).json).toEqual({
      proposals: [],
    });

    await h.owner.pool.query(
      `UPDATE connector_proposal SET decided_at = now() - interval '31 days' WHERE id = $1`,
      [id],
    );
    await purgeDecidedProposals(h.runtime.db);
    expect((await tool(both, 'list_proposals')).json).toEqual({ proposals: [] });
  });

  it('limits waiting proposals and proposals per hour', async () => {
    const user = await h.newAccount('busy@example.org');
    const { access } = await connect(user.cookie);
    const propose = () =>
      tool(access, 'propose_cards', {
        title: 'T',
        cards: [{ type: 'basic', front: 'Q', back: 'A' }],
      });
    await h.owner.pool.query(
      `INSERT INTO connector_proposal (user_id, id, title, payload, note_count)
       SELECT $1, gen_random_uuid(), 'x', '{}', 1 FROM generate_series(1, $2::int)`,
      [user.id, MAX_OPEN_PROPOSALS],
    );
    expect(await propose()).toMatchObject({ isError: true });
    await h.owner.pool.query('DELETE FROM connector_proposal WHERE user_id = $1', [user.id]);
    expect((await propose()).isError).toBe(false);
    await h.owner.pool.query(
      `UPDATE auth_rate_limit SET hits = ${String(RULES.connectorProposalUser.limit)}
       WHERE key LIKE 'connector_proposal_user:%'`,
    );
    expect((await propose()).text).toContain('Too many proposals');
  });
});

// Last: the jump in time also ends the sessions of the other tests.
describe('fair use', () => {
  it('refuses several calls in one request', async () => {
    const { access } = await connect(alice.cookie);
    const one = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_decks' } };
    const res = await rawMcp(access, {}, JSON.stringify([one, { ...one, id: 2 }]));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'batch_not_supported' });
  });

  it('keeps the app responsive while one connection floods the tools', async () => {
    const { access } = await connect(alice.cookie);
    const call = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'study_overview', arguments: {} },
    });
    const flood = Array.from({ length: 40 }, async () => (await rawMcp(access, {}, call)).text());
    const me = await h.call('GET', '/api/connector/connections', { cookie: bob.cookie });
    expect(me.status).toBe(200);
    const answers = await Promise.all(flood);
    const refused = answers.filter((a) => a.includes('Too many calls at the same time'));
    // One runs, five wait; the exact rest depends on how fast they finish.
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.length).toBeLessThan(40);
    expect((await tool(access, 'list_decks')).isError).toBe(false);
  });
});

describe('cleaning up', () => {
  it('removes decided proposals after 30 days for everybody, open ones never', async () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const rows = [
      [alice.id, ids[0], 'accepted', '31 days'],
      [bob.id, ids[1], 'rejected', '29 days'],
      [bob.id, ids[2], 'open', null],
    ];
    for (const [user, id, status, age] of rows) {
      await h.owner.pool.query(
        `INSERT INTO connector_proposal (user_id, id, title, payload, note_count, status, decided_at)
         VALUES ($1, $2, 't', '{}', 1, $3, now() - $4::interval)`,
        [user, id, status, age],
      );
    }
    await purgeDecidedProposals(h.runtime.db);
    const left = await h.owner.pool.query<{ id: string }>(
      'SELECT id FROM connector_proposal WHERE id = ANY($1)',
      [ids],
    );
    expect(left.rows.map((r) => r.id).sort()).toEqual([ids[1], ids[2]].sort());
  });

  it('keeps at most ten connections and cleans up dead ones', async () => {
    const user = await h.newAccount('many@example.org');
    for (let i = 0; i < 12; i += 1) await connect(user.cookie);
    expect(
      (await h.call('GET', '/api/connector/connections', { cookie: user.cookie })).json[
        'connections'
      ],
    ).toHaveLength(10);
    h.clock.offsetMs = 61 * 86_400_000;
    await h.auth.maintenance();
    const left = await h.owner.pool.query(
      'SELECT (SELECT count(*)::int FROM auth_connector_grant) + (SELECT count(*)::int FROM auth_connector_token) + (SELECT count(*)::int FROM auth_connector_code) AS n',
    );
    expect(left.rows[0]).toEqual({ n: 0 });
  });
});
