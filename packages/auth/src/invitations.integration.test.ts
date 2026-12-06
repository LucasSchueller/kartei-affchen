import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@kartei/db';
import { createTestDatabase, type TestDatabase } from '@kartei/db/testing';
import type { Logger } from '@kartei/log';
import type { Mailer, MailMessage } from './mail/mailer.js';
import { createAuth, type AuthResult, type AuthService, type RequestMeta } from './service.js';

const PASSWORD = 'correct horse battery';
const BASE = 'http://localhost:3000';
const DAY = 24 * 60 * 60 * 1000;

describe('invitations and account deletion on Postgres', () => {
  let testDb: TestDatabase;
  let runtime: ReturnType<typeof createDb>;
  let admin: ReturnType<typeof createDb>;
  let mediaDir: string;
  let clock = new Date();
  let failRemoval = false;
  let mailFails = false;
  const sent: MailMessage[] = [];
  let invite: AuthService;
  let open: AuthService;
  let mailing: AuthService;
  let counter = 0;

  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => log,
  };
  const mailer: Mailer = {
    enabled: true,
    send: (m) => {
      if (mailFails) return Promise.reject(new Error('smtp down'));
      sent.push(m);
      return Promise.resolve();
    },
  };
  const meta = (cookie: string | null = null): RequestMeta => ({
    clientIp: '203.0.113.7',
    userAgent: 'vitest',
    cookie,
  });
  const cookieOf = (setCookie: string[]): string =>
    setCookie.map((c) => c.split(';')[0]).join('; ');
  const tokenOf = (link: string | null): string => link?.split('#t=')[1] ?? '';
  const must = <T>(res: AuthResult<T>): { value: T; setCookie: string[] } => {
    if (!res.ok) throw new Error(`unexpected ${res.error}`);
    return res;
  };
  const count = async (sql: string, params: unknown[] = []): Promise<number> =>
    (await admin.pool.query(sql, params)).rowCount ?? 0;

  async function invitation(email: string) {
    const res = must(await invite.admin.createInvitation(email, null));
    return { ...res.value, token: tokenOf(res.value.link) };
  }
  async function newAccount(email: string) {
    const inv = await invitation(email);
    const reg = must(
      await invite.register({ token: inv.token, name: 'T', password: PASSWORD }, meta()),
    );
    return { user: reg.value, cookie: cookieOf(reg.setCookie) };
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.migrate();
    runtime = createDb(testDb.appUrl);
    admin = createDb(testDb.migrationUrl);
    mediaDir = await mkdtemp(path.join(tmpdir(), 'kartei-media-'));
    const common = {
      db: runtime.db,
      baseUrl: BASE,
      secret: 'test-secret',
      adminEmails: ['Admin@Example.org'],
      mediaDir,
      log,
      now: () => clock,
      removeMediaDir: (dir: string) =>
        failRemoval ? Promise.reject(new Error('disk')) : rm(dir, { recursive: true, force: true }),
    };
    invite = createAuth({ ...common, registrationMode: 'invite' });
    mailing = createAuth({ ...common, mailer, registrationMode: 'invite' });
    open = createAuth({ ...common, registrationMode: 'open' });
  });

  afterAll(async () => {
    await runtime?.pool.end();
    await admin?.pool.end();
    await testDb?.drop();
    if (mediaDir) await rm(mediaDir, { recursive: true, force: true });
  });

  it('creates an invitation, redeems it once and creates the account for the invited address', async () => {
    const inv = await invitation('Melli@Example.org');
    expect(inv.mailed).toBe(false);
    expect(inv.link).toBe(`${BASE}/einladung#t=${inv.token}`);
    expect(inv.invitation).toMatchObject({ email: 'melli@example.org', status: 'open' });
    expect(new Date(inv.invitation.expiresAt).getTime() - clock.getTime()).toBe(7 * DAY);

    const { rows } = await admin.pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM auth_invitation WHERE id = $1',
      [inv.invitation.id],
    );
    expect(rows[0]?.token_hash).toBe(createHash('sha256').update(inv.token).digest('hex'));
    expect(JSON.stringify(rows)).not.toContain(inv.token);

    const checked = must(await invite.checkInvitation(inv.token));
    expect(checked.value.email).toBe('melli@example.org');

    // The typed address is ignored, the invitation decides.
    const reg = must(
      await invite.register(
        { token: inv.token, email: 'someone.else@example.org', name: 'Melli', password: PASSWORD },
        meta(),
      ),
    );
    expect(reg.value.email).toBe('melli@example.org');
    expect(cookieOf(reg.setCookie)).toContain('kartei.session_token=');
    const user = await admin.pool.query<{ email_verified: boolean }>(
      "SELECT email_verified FROM auth_user WHERE email = 'melli@example.org'",
    );
    expect(user.rows[0]?.email_verified).toBe(true);
    expect(await count("SELECT 1 FROM auth_user WHERE email = 'someone.else@example.org'")).toBe(0);
    expect((await invite.me(meta(cookieOf(reg.setCookie))))?.user.id).toBe(reg.value.id);

    // The token is spent: checking and a second redemption both fail.
    expect(await invite.checkInvitation(inv.token)).toMatchObject({
      ok: false,
      status: 410,
      error: 'invitation_used',
    });
    expect(
      await invite.register({ token: inv.token, name: 'Again', password: PASSWORD }, meta()),
    ).toMatchObject({ ok: false, error: 'invitation_used' });
    const used = await admin.pool.query<{ used_by: string }>(
      'SELECT used_by FROM auth_invitation WHERE id = $1',
      [inv.invitation.id],
    );
    expect(used.rows[0]?.used_by).toBe(reg.value.id);
  });

  it('rejects registration without an invitation and unknown tokens in invite mode', async () => {
    expect(
      await invite.register({ email: 'free@example.org', name: 'F', password: PASSWORD }, meta()),
    ).toMatchObject({ ok: false, error: 'invitation_invalid' });
    expect(
      await invite.register({ token: 'not-a-token', name: 'F', password: PASSWORD }, meta()),
    ).toMatchObject({ ok: false, error: 'invitation_invalid' });
    expect(await count("SELECT 1 FROM auth_user WHERE email = 'free@example.org'")).toBe(0);
  });

  it('lets an invitation expire after 7 days', async () => {
    const inv = await invitation('late@example.org');
    clock = new Date(clock.getTime() + 7 * DAY + 1000);
    try {
      expect(await invite.checkInvitation(inv.token)).toMatchObject({
        ok: false,
        error: 'invitation_expired',
      });
      expect(
        await invite.register({ token: inv.token, name: 'L', password: PASSWORD }, meta()),
      ).toMatchObject({ ok: false, error: 'invitation_expired' });
      expect(await count("SELECT 1 FROM auth_user WHERE email = 'late@example.org'")).toBe(0);
    } finally {
      clock = new Date(clock.getTime() - 7 * DAY - 1000);
    }
  });

  it('refuses invitations for existing accounts and open invitations', async () => {
    await newAccount('taken@example.org');
    expect(await invite.admin.createInvitation('taken@example.org', null)).toMatchObject({
      ok: false,
      status: 409,
      error: 'email_taken',
    });
    await invitation('twice@example.org');
    expect(await invite.admin.createInvitation('Twice@example.org', null)).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(await invite.admin.createInvitation('not an address', null)).toMatchObject({
      ok: false,
      error: 'validation',
    });
  });

  it('lets exactly one of two simultaneous redemptions win', async () => {
    const inv = await invitation('race@example.org');
    const results = await Promise.all([
      invite.register({ token: inv.token, name: 'A', password: PASSWORD }, meta()),
      invite.register({ token: inv.token, name: 'B', password: PASSWORD }, meta()),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await count("SELECT 1 FROM auth_user WHERE email = 'race@example.org'")).toBe(1);
  });

  it('keeps the invitation open when the account cannot be created', async () => {
    const inv = await invitation('weak@example.org');
    expect(
      await invite.register({ token: inv.token, name: 'W', password: 'short' }, meta()),
    ).toMatchObject({ ok: false, error: 'weak_password' });
    expect(must(await invite.checkInvitation(inv.token)).value.email).toBe('weak@example.org');
    must(await invite.register({ token: inv.token, name: 'W', password: PASSWORD }, meta()));
  });

  it('revokes and renews invitations; a renewed link replaces the old one', async () => {
    const first = await invitation('renew@example.org');
    const renewed = must(await invite.admin.renewInvitation(first.invitation.id)).value;
    expect(tokenOf(renewed.link)).not.toBe(first.token);
    expect(await invite.checkInvitation(first.token)).toMatchObject({
      ok: false,
      error: 'invitation_invalid',
    });
    expect(await invite.admin.revokeInvitation(first.invitation.id)).toBe(true);
    expect(await invite.admin.revokeInvitation(first.invitation.id)).toBe(false);
    expect(
      await invite.register(
        { token: tokenOf(renewed.link), name: 'R', password: PASSWORD },
        meta(),
      ),
    ).toMatchObject({ ok: false, error: 'invitation_invalid' });
    expect(
      await invite.admin.renewInvitation('018f0000-0000-7000-8000-000000000000'),
    ).toMatchObject({ ok: false, status: 404 });
    const listed = (await invite.admin.listInvitations()).find((i) => i.id === first.invitation.id);
    expect(listed?.status).toBe('revoked');
  });

  it('mails the invitation when a mailer exists and shows the link when sending fails', async () => {
    const ok = must(await mailing.admin.createInvitation('mailed@example.org', null)).value;
    expect(ok).toMatchObject({ mailed: true, link: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('mailed@example.org');
    expect(sent[0]?.text).toContain(`${BASE}/einladung#t=`);

    mailFails = true;
    try {
      const fallback = must(await mailing.admin.createInvitation('nomail@example.org', null)).value;
      expect(fallback.mailed).toBe(false);
      expect(fallback.link).toContain('/einladung#t=');
    } finally {
      mailFails = false;
    }
  });

  it('opens admin addresses only with an invitation, even in open mode', async () => {
    expect(
      await open.register({ email: 'admin@example.org', name: 'A', password: PASSWORD }, meta()),
    ).toMatchObject({ ok: false, error: 'invitation_invalid' });
    expect(await count("SELECT 1 FROM auth_user WHERE email = 'admin@example.org'")).toBe(0);

    const inv = await invitation('ADMIN@example.org');
    const reg = must(
      await open.register({ token: inv.token, name: 'Admin', password: PASSWORD }, meta()),
    );
    expect(reg.value).toMatchObject({ email: 'admin@example.org', isAdmin: true });
  });

  describe('deleting an account', () => {
    it('removes everything of that account and nothing of another', async () => {
      const a = await newAccount(`del-a${++counter}@example.org`);
      const b = await newAccount(`del-b${++counter}@example.org`);
      const second = must(await invite.signIn({ email: a.user.email, password: PASSWORD }, meta()));
      await mkdir(path.join(mediaDir, a.user.id), { recursive: true });
      await writeFile(path.join(mediaDir, a.user.id, 'img.png'), 'x');
      await mkdir(path.join(mediaDir, b.user.id), { recursive: true });
      await writeFile(path.join(mediaDir, b.user.id, 'img.png'), 'x');

      // A wrong password deletes nothing and counts towards the lock.
      expect(await invite.deleteAccount('wrong password!', meta(a.cookie))).toMatchObject({
        ok: false,
        status: 401,
        error: 'invalid_credentials',
      });
      expect(await count('SELECT 1 FROM auth_user WHERE id = $1', [a.user.id])).toBe(1);
      expect(await count('SELECT 1 FROM auth_lockout')).toBeGreaterThan(0);

      const res = must(await invite.deleteAccount(PASSWORD, meta(a.cookie)));
      expect(res.setCookie.join(';')).toContain('kartei.session_token=');

      for (const table of [
        'auth_user WHERE id',
        'auth_session WHERE user_id',
        'auth_account WHERE user_id',
      ]) {
        expect(await count(`SELECT 1 FROM ${table} = $1`, [a.user.id])).toBe(0);
        expect(await count(`SELECT 1 FROM ${table} = $1`, [b.user.id])).toBeGreaterThan(0);
      }
      expect(await count('SELECT 1 FROM auth_invitation WHERE email = $1', [a.user.email])).toBe(0);
      expect(await count('SELECT 1 FROM auth_invitation WHERE email = $1', [b.user.email])).toBe(1);
      expect(await count('SELECT 1 FROM auth_lockout')).toBe(0);
      expect(await count('SELECT 1 FROM auth_deleted_user WHERE user_id = $1', [a.user.id])).toBe(
        0,
      );
      const folders = await readdir(mediaDir);
      expect(folders).not.toContain(a.user.id);
      expect(folders).toContain(b.user.id);

      // Both sessions of the deleted account are dead at once, the other account is untouched.
      expect(await invite.me(meta(a.cookie))).toBeNull();
      expect(await invite.me(meta(cookieOf(second.setCookie)))).toBeNull();
      expect((await invite.me(meta(b.cookie)))?.user.id).toBe(b.user.id);
      expect(
        await invite.signIn({ email: a.user.email, password: PASSWORD }, meta()),
      ).toMatchObject({
        ok: false,
        error: 'invalid_credentials',
      });
    });

    it('keeps the tombstone when media removal fails and the maintenance run finishes it', async () => {
      const a = await newAccount(`del-c${++counter}@example.org`);
      await mkdir(path.join(mediaDir, a.user.id), { recursive: true });
      const stranger = '018f1111-1111-7111-8111-111111111111'; // never belonged to a deleted account
      await mkdir(path.join(mediaDir, stranger), { recursive: true });
      // Tombstone of an account that still exists (deletion never happened): media must stay.
      const alive = await newAccount(`del-d${++counter}@example.org`);
      await mkdir(path.join(mediaDir, alive.user.id), { recursive: true });
      await admin.pool.query('INSERT INTO auth_deleted_user (user_id) VALUES ($1)', [
        alive.user.id,
      ]);

      failRemoval = true;
      must(await invite.deleteAccount(PASSWORD, meta(a.cookie)));
      failRemoval = false;
      expect(await count('SELECT 1 FROM auth_deleted_user WHERE user_id = $1', [a.user.id])).toBe(
        1,
      );
      expect(await readdir(mediaDir)).toContain(a.user.id);

      const report = await invite.maintenance();
      expect(report).toMatchObject({ skipped: false, media: 1 });
      const folders = await readdir(mediaDir);
      expect(folders).not.toContain(a.user.id);
      expect(folders).toContain(stranger);
      expect(folders).toContain(alive.user.id);
      // The tombstone of the existing account may be an unfinished deletion: kept for an hour.
      expect(await count('SELECT 1 FROM auth_deleted_user')).toBe(1);

      clock = new Date(clock.getTime() + 2 * 60 * 60 * 1000);
      try {
        expect(await invite.maintenance()).toMatchObject({ skipped: false, media: 1 });
      } finally {
        clock = new Date(clock.getTime() - 2 * 60 * 60 * 1000);
      }
      expect(await count('SELECT 1 FROM auth_deleted_user')).toBe(0);
      expect(await readdir(mediaDir)).toContain(alive.user.id);
    });
  });

  it('does not renew revoked invitations or ones whose address is taken meanwhile', async () => {
    const revoked = await invitation('revived@example.org');
    await invite.admin.revokeInvitation(revoked.invitation.id);
    expect(await invite.admin.renewInvitation(revoked.invitation.id)).toMatchObject({
      ok: false,
      error: 'invitation_invalid',
    });
    expect(await invite.checkInvitation(revoked.token)).toMatchObject({ ok: false });

    const stale = await invitation('clash@example.org');
    await invite.admin.revokeInvitation(stale.invitation.id);
    await invitation('clash@example.org'); // a newer open invitation for the same address
    const old = await invitation('clash2@example.org');
    clock = new Date(clock.getTime() + 8 * DAY);
    try {
      await invitation('clash2@example.org'); // the old one expired, a fresh one is open
      expect(await invite.admin.renewInvitation(old.invitation.id)).toMatchObject({
        ok: false,
        status: 409,
        error: 'email_taken',
      });
    } finally {
      clock = new Date(clock.getTime() - 8 * DAY);
    }

    const accountless = await invitation('later@example.org');
    await admin.pool.query(
      "INSERT INTO auth_user (id, name, email, email_verified) VALUES ('018f2222-2222-7222-8222-222222222222', 'X', 'later@example.org', true)",
    );
    expect(await invite.admin.renewInvitation(accountless.invitation.id)).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('treats composed and decomposed spellings of an address as one', async () => {
    const composed = 'jos\u00e9@example.org';
    const decomposed = 'jose\u0301@example.org';
    const inv = await invitation(composed);
    expect(inv.invitation.email).toBe(composed);
    expect(await invite.admin.createInvitation(decomposed, null)).toMatchObject({
      ok: false,
      error: 'email_taken',
    });
    // Better Auth rejects non-ASCII addresses; that must be a 422 and leave the invitation open.
    expect(
      await invite.register({ token: inv.token, name: 'J', password: PASSWORD }, meta()),
    ).toMatchObject({ ok: false, status: 422, error: 'validation' });
    expect(must(await invite.checkInvitation(inv.token)).value.email).toBe(composed);
    expect(await invite.signIn({ email: decomposed, password: PASSWORD }, meta())).toMatchObject({
      ok: false,
      error: 'validation',
    });
  });

  it('runs maintenance on a single pooled connection (no second connection during the lock)', async () => {
    const tiny = createDb(testDb.appUrl, 1);
    try {
      const svc = createAuth({
        db: tiny.db,
        baseUrl: BASE,
        secret: 'test-secret',
        registrationMode: 'invite',
        adminEmails: [],
        mediaDir,
        log,
        now: () => clock,
      });
      expect(await svc.maintenance()).toMatchObject({ skipped: false });
    } finally {
      await tiny.pool.end();
    }
  }, 10_000);

  it('skips the maintenance run while another instance holds the lock', async () => {
    const client = await admin.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(727100002)');
      expect(await invite.maintenance()).toMatchObject({ skipped: true });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    expect((await invite.maintenance()).skipped).toBe(false);
  });
});
