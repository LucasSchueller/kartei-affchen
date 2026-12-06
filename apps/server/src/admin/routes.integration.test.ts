import type { Mailer } from '@kartei/auth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, PASSWORD, type Harness } from '../auth/harness.testing.js';
import { runCli } from '../cli.js';

const fragmentToken = (link: string): string => new URL(link).hash.replace('#t=', '');
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

/** Registers the admin address through an invitation and returns its session cookie. */
async function signInAdmin(h: Harness): Promise<string> {
  const inv = await h.auth.admin.createInvitation('admin@example.org', null);
  if (!inv.ok || inv.value.link === null) throw new Error('no invitation link');
  const res = await h.call('POST', '/api/auth/register', {
    body: { token: fragmentToken(inv.value.link), name: 'Admin', password: PASSWORD },
  });
  return res.cookie;
}

describe('/api/admin and /api/legal without a mailer', () => {
  let h: Harness;
  let admin: string;

  beforeAll(async () => {
    h = await createHarness({
      mail: 'none',
      adminEmails: ['admin@example.org', 'admin2@example.org'],
      legal: { imprint: '# Impressum\n\nText', privacy: null },
    });
    admin = await signInAdmin(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it('every admin route answers 401 without a session and 403 for other users', async () => {
    const user = await h.newAccount('someone@example.org');
    const targets: Array<[string, string, unknown?]> = [
      ['GET', '/api/admin/invitations'],
      ['POST', '/api/admin/invitations', { email: 'x@example.org' }],
      ['POST', `/api/admin/invitations/${UNKNOWN}/renew`],
      ['DELETE', `/api/admin/invitations/${UNKNOWN}`],
      ['GET', '/api/admin/users'],
      ['POST', `/api/admin/users/${UNKNOWN}/reset-link`],
      ['POST', `/api/admin/users/${UNKNOWN}/revoke-sessions`],
      ['POST', `/api/admin/users/${UNKNOWN}/unlock`],
    ];
    for (const [method, path, body] of targets) {
      const opts = body === undefined ? {} : { body };
      expect([path, (await h.call(method, path, opts)).status]).toEqual([path, 401]);
      expect([path, (await h.call(method, path, { ...opts, cookie: user.cookie })).status]).toEqual(
        [path, 403],
      );
    }
  });

  it('refuses reset links for admin accounts and logs admin actions without addresses', async () => {
    const inv = await h.auth.admin.createInvitation('admin2@example.org', null);
    if (!inv.ok || inv.value.link === null) throw new Error('no invitation link');
    const reg = await h.call('POST', '/api/auth/register', {
      body: { token: fragmentToken(inv.value.link), name: 'Admin2', password: PASSWORD },
    });
    const admin2 = (reg.json['user'] as { id: string }).id;
    const denied = await h.call('POST', `/api/admin/users/${admin2}/reset-link`, { cookie: admin });
    expect([denied.status, denied.json['error']]).toEqual([403, 'forbidden']);
    expect(h.logs.join('\n')).not.toContain('admin.reset_link');

    const user = await h.newAccount('logged@example.org');
    const ok = await h.call('POST', `/api/admin/users/${user.id}/reset-link`, { cookie: admin });
    expect(ok.status).toBe(200);
    await h.call('POST', `/api/admin/users/${user.id}/unlock`, { cookie: admin });
    await h.call('POST', `/api/admin/users/${user.id}/revoke-sessions`, { cookie: admin });
    const lines = h.logs.filter((l) => l.includes('admin.'));
    const resetLine = lines.find((l) => l.includes('admin.reset_link')) ?? '';
    expect(resetLine).toContain(user.id);
    expect(resetLine).toContain('actorId');
    expect(lines.some((l) => l.includes('admin.unlock'))).toBe(true);
    expect(lines.some((l) => l.includes('admin.revoke_sessions'))).toBe(true);
    for (const l of lines) {
      expect(l).not.toContain('example.org');
      expect(l).not.toContain('#t=');
    }
  });

  it('creates, lists, renews and revokes invitations; duplicates and accounts give 409', async () => {
    const create = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'melli@example.org' },
    });
    expect(create.status).toBe(201);
    expect(create.json).toMatchObject({ mailed: false });
    const link = String(create.json['link']);
    expect(link).toContain('#t=');
    const id = (create.json['invitation'] as { id: string }).id;

    const again = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'melli@example.org' },
    });
    expect([again.status, again.json['error']]).toEqual([409, 'email_taken']);
    await h.newAccount('exists@example.org');
    const taken = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'exists@example.org' },
    });
    expect(taken.status).toBe(409);
    const bad = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'nope' },
    });
    expect(bad.status).toBe(422);

    const list = await h.call('GET', '/api/admin/invitations', { cookie: admin });
    expect(list.text).toContain('melli@example.org');
    expect(list.text).not.toContain(fragmentToken(link));

    const renewed = await h.call('POST', `/api/admin/invitations/${id}/renew`, { cookie: admin });
    expect(renewed.status).toBe(200);
    expect(fragmentToken(String(renewed.json['link']))).not.toBe(fragmentToken(link));

    const revoke = (): Promise<{ status: number }> =>
      h.call('DELETE', `/api/admin/invitations/${id}`, { cookie: admin });
    expect((await revoke()).status).toBe(204);
    expect((await revoke()).status).toBe(404);
  });

  it('lists users, creates reset links, ends sessions and lifts locks', async () => {
    const user = await h.newAccount('lena@example.org');
    const post = (path: string): Promise<{ status: number; json: Record<string, unknown> }> =>
      h.call('POST', path, { cookie: admin });
    const listUsers = async (): Promise<
      Array<{ id: string; email: string; sessions: number; locked: boolean }>
    > =>
      (await h.call('GET', '/api/admin/users', { cookie: admin })).json['users'] as Array<{
        id: string;
        email: string;
        sessions: number;
        locked: boolean;
      }>;

    expect((await listUsers()).find((u) => u.email === 'lena@example.org')).toMatchObject({
      id: user.id,
      sessions: 1,
      locked: false,
    });

    const reset = await post(`/api/admin/users/${user.id}/reset-link`);
    expect(reset.json).toMatchObject({ mailed: false });
    expect(String(reset.json['link'])).toContain('/passwort-neu#t=');
    expect((await post(`/api/admin/users/${UNKNOWN}/reset-link`)).status).toBe(404);

    for (let i = 0; i < 10; i++) await h.auth.limiter.recordFailure('lena@example.org');
    expect((await listUsers()).find((u) => u.id === user.id)?.locked).toBe(true);
    expect((await post(`/api/admin/users/${user.id}/unlock`)).status).toBe(204);
    expect((await listUsers()).find((u) => u.id === user.id)?.locked).toBe(false);

    expect(
      (await h.call('GET', '/api/auth/me', { cookie: user.cookie })).json['user'],
    ).not.toBeNull();
    expect((await post(`/api/admin/users/${user.id}/revoke-sessions`)).status).toBe(204);
    expect((await h.call('GET', '/api/auth/me', { cookie: user.cookie })).json['user']).toBeNull();
    expect((await post(`/api/admin/users/${UNKNOWN}/revoke-sessions`)).status).toBe(404);
    expect((await post(`/api/admin/users/${UNKNOWN}/unlock`)).status).toBe(404);
  });

  it('serves the legal texts, null where none is set, 404 for other pages', async () => {
    expect((await h.call('GET', '/api/legal/impressum')).json).toEqual({
      markdown: '# Impressum\n\nText',
    });
    expect((await h.call('GET', '/api/legal/datenschutz')).json).toEqual({ markdown: null });
    expect((await h.call('GET', '/api/legal/other')).status).toBe(404);
  });

  it('the command line prints only the link and maps failures to exit codes', async () => {
    const out: string[] = [];
    const deps = { auth: h.auth, out: (l: string) => out.push(l), err: () => undefined };
    expect(await runCli(['invite', 'first@example.org'], deps)).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('/einladung#t=');
    expect(await runCli(['invite', 'first@example.org'], deps)).toBe(1);
    await h.newAccount('cli@example.org');
    expect(await runCli(['reset-link', 'cli@example.org'], deps)).toBe(0);
    expect(out[1]).toContain('/passwort-neu#t=');
    expect(await runCli(['unlock', 'cli@example.org'], deps)).toBe(0);
    expect(await runCli(['unlock', 'ghost@example.org'], deps)).toBe(1);
    expect(out).toHaveLength(2);
  });
});

describe('/api/admin with a mailer', () => {
  let h: Harness;
  let admin: string;
  const sent: string[] = [];
  let failing = false;
  const mailer: Mailer = {
    enabled: true,
    send: (m) => {
      if (failing) return Promise.reject(new Error('smtp down'));
      sent.push(m.to);
      return Promise.resolve();
    },
  };

  beforeAll(async () => {
    h = await createHarness({ mail: mailer });
    // A failing mailer makes the invitation come back as a link, which bootstraps the admin.
    failing = true;
    admin = await signInAdmin(h);
    failing = false;
  });
  afterAll(async () => {
    await h.close();
  });

  it('mails invitations and reset links; a failing mailer falls back to the link', async () => {
    const ok = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'mailed@example.org' },
    });
    expect(ok.json).toMatchObject({ mailed: true, link: null });
    expect(sent).toContain('mailed@example.org');

    const user = await h.newAccount('reset@example.org');
    const reset = await h.call('POST', `/api/admin/users/${user.id}/reset-link`, { cookie: admin });
    expect(reset.json).toEqual({ link: null, mailed: true });
    expect(sent).toContain('reset@example.org');

    failing = true;
    const down = await h.call('POST', '/api/admin/invitations', {
      cookie: admin,
      body: { email: 'fallback@example.org' },
    });
    expect(down.json).toMatchObject({ mailed: false });
    expect(String(down.json['link'])).toContain('#t=');
    const resetDown = await h.call('POST', `/api/admin/users/${user.id}/reset-link`, {
      cookie: admin,
    });
    expect(resetDown.json).toMatchObject({ mailed: false });
    expect(String(resetDown.json['link'])).toContain('#t=');
  });
});
