import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuth, type AuthService, type Mailer, type PasswordHasher } from '@kartei/auth';
import { createDb } from '@kartei/db';
import { SYNC_ACCOUNT_HEADER } from '@kartei/sync-protocol';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import type { Hono } from 'hono';
import { createApp, type AppEnv } from '../app.js';
import { createServerLogger } from '../logging.js';
import { adminRoutes } from '../admin/routes.js';
import { legalRoutes } from '../legal.js';
import { createAuthRoutes } from './routes.js';

export const BASE = 'http://localhost:3000';
export const PASSWORD = 'correct horse battery';

export interface CallOptions {
  body?: unknown;
  /** Raw body, sent as is (malformed JSON, oversized bodies). */
  raw?: string;
  cookie?: string;
  /** Socket peer address as the server sees it (default: a fresh address per call). */
  peer?: string;
  forwardedFor?: string;
  /** `null` sends no Origin; default is the origin of BASE_URL. */
  origin?: string | null;
  contentType?: string | null;
  userAgent?: string;
  /** Account the client believes to be signed in (`X-Sync-Account`). */
  account?: string;
}

export interface Reply {
  status: number;
  json: Record<string, unknown>;
  text: string;
  headers: Headers;
  /** `name=value` pairs of all `Set-Cookie` headers, ready for a `Cookie` header. */
  cookie: string;
}

export interface Harness {
  app: Hono<AppEnv>;
  auth: AuthService;
  testDb: TestDatabase;
  /** Owner connection (bypasses RLS, for fixtures and forced state). */
  owner: ReturnType<typeof createDb>;
  /** Runtime connection (role kartei_app). */
  runtime: ReturnType<typeof createDb>;
  /** Shifts the auth service clock (tests of expiry); 0 by default. */
  clock: { offsetMs: number };
  /** Every log line written by the app and the auth service. */
  logs: string[];
  /** Reset links sent by the (stubbed) mail path. */
  resetMails: Array<{ email: string; link: string }>;
  call(method: string, path: string, options?: CallOptions): Promise<Reply>;
  /** Registers an account through the service (open mode of the harness) and returns its cookie. */
  newAccount(email: string, password?: string): Promise<{ id: string; cookie: string }>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  trustedProxies?: string[];
  hasher?: PasswordHasher;
  adminEmails?: string[];
  /** Google credentials (the test stubs Google's endpoints through `fetch`). */
  google?: { clientId: string; clientSecret: string };
  /** Mail path: `stub` (default, reset mails land in `resetMails`), `none` (links only) or a mailer. */
  mail?: 'stub' | 'none' | Mailer;
  /** Operator legal texts; default none. */
  legal?: { imprint: string | null; privacy: string | null };
  configure?: (
    app: Hono<AppEnv>,
    h: { auth: AuthService; db: ReturnType<typeof createDb>['db'] },
  ) => void;
}

const cookieOf = (headers: Headers): string =>
  headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const testDb = await createTestDatabase();
  await testDb.migrate();
  const runtime = createDb(testDb.appUrl);
  const owner = createDb(testDb.migrationUrl, 2);
  const dir = mkdtempSync(join(tmpdir(), 'kartei-auth-routes-'));
  const logs: string[] = [];
  const log = createServerLogger('debug', (line) => logs.push(line));
  const resetMails: Array<{ email: string; link: string }> = [];
  const clock = { offsetMs: 0 };
  let peer = '10.0.0.1';
  let seq = 0;
  // Default sender: a fresh address per call, so per-IP rate limits only bite where a test asks for it.
  const nextPeer = (): string =>
    `198.18.${String(Math.floor(seq / 250))}.${String((seq++ % 250) + 1)}`;

  const auth = createAuth({
    db: runtime.db,
    baseUrl: BASE,
    secret: 'harness-secret-that-is-long-enough-for-hkdf',
    registrationMode: 'open',
    now: () => new Date(Date.now() + clock.offsetMs),
    adminEmails: options.adminEmails ?? ['admin@example.org'],
    log: log.child({ scope: 'auth' }),
    mediaDir: join(dir, 'media'),
    ...(options.mail === undefined || options.mail === 'stub'
      ? {
          sendResetLink: (to: { email: string; link: string }) => {
            resetMails.push(to);
            return Promise.resolve();
          },
        }
      : options.mail === 'none'
        ? { sendResetLink: null }
        : { mailer: options.mail }),
    ...(options.hasher ? { hasher: options.hasher } : {}),
    ...(options.google ? { google: options.google } : {}),
  });

  const app = createApp({
    checkDatabase: () => Promise.resolve({ ok: true }),
    trustedProxies: options.trustedProxies ?? ['10.0.0.1'],
    baseUrl: BASE,
    mediaDir: dir,
    version: 'test',
    webRoot: dir,
    log,
    accounts: true,
    getRemoteAddress: () => peer,
    configure: (a) => {
      a.route('/', createAuthRoutes(auth, { registrationMode: 'open', mail: false }));
      a.route('/', adminRoutes(auth));
      a.route('/', legalRoutes(options.legal ?? { imprint: null, privacy: null }));
      options.configure?.(a, { auth, db: runtime.db });
    },
  });

  async function call(method: string, path: string, o: CallOptions = {}): Promise<Reply> {
    const headers = new Headers();
    const origin = o.origin === undefined ? BASE : o.origin;
    if (origin !== null) headers.set('origin', origin);
    const hasBody = o.body !== undefined || o.raw !== undefined;
    const contentType = o.contentType === undefined ? 'application/json' : o.contentType;
    if (hasBody && contentType !== null) headers.set('content-type', contentType);
    if (o.cookie) headers.set('cookie', o.cookie);
    if (o.forwardedFor) headers.set('x-forwarded-for', o.forwardedFor);
    headers.set('user-agent', o.userAgent ?? 'vitest');
    if (o.account) headers.set(SYNC_ACCOUNT_HEADER, o.account);
    peer = o.peer ?? nextPeer();
    const res = await app.request(path, {
      method,
      headers,
      ...(hasBody ? { body: o.raw ?? JSON.stringify(o.body) } : {}),
    });
    const text = await res.text();
    // API answers are JSON objects or empty; the static fallback is never requested here.
    const json = text.startsWith('{') ? (JSON.parse(text) as Record<string, unknown>) : {};
    return { status: res.status, json, text, headers: res.headers, cookie: cookieOf(res.headers) };
  }

  return {
    app,
    auth,
    testDb,
    owner,
    runtime,
    logs,
    clock,
    resetMails,
    call,
    async newAccount(email, password = PASSWORD) {
      const res = await auth.register(
        { email, name: 'Test', password },
        { clientIp: '192.0.2.1', userAgent: 'vitest', cookie: null },
      );
      if (!res.ok) throw new Error(`register failed: ${res.error}`);
      return { id: res.value.id, cookie: res.setCookie.map((c) => c.split(';')[0]).join('; ') };
    },
    async close() {
      await runtime.pool.end();
      await owner.pool.end();
      await testDb.drop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
