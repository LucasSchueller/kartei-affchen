import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const base = {
  DATABASE_URL: 'postgres://kartei_app:s3cret-pw@db:5432/kartei',
  DATABASE_MIGRATION_URL: 'postgres://kartei_owner:own3r-pw@db:5432/kartei',
  TRUSTED_PROXIES: '172.18.0.0/16, ::1',
};

const dir = mkdtempSync(join(tmpdir(), 'kartei-config-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const file = (name: string, content: string): string => {
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
};

function problems(env: NodeJS.ProcessEnv): string[] {
  try {
    loadConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return [...e.problems];
    throw e;
  }
  return [];
}

describe('loadConfig', () => {
  it('applies defaults for the minimal configuration', () => {
    const c = loadConfig(base);
    expect(c).toMatchObject({
      port: 3000,
      mediaDir: '/data/media',
      registrationMode: 'invite',
      appVersion: '0.0.0-dev',
      trustedProxies: ['172.18.0.0/16', '::1'],
      baseUrl: undefined,
      google: undefined,
    });
  });

  it('parses all optional variables', () => {
    const c = loadConfig({
      ...base,
      PORT: '8080',
      MEDIA_DIR: '/srv/media',
      BASE_URL: 'https://kartei.amoplex.de/',
      AUTH_SECRET: 'x'.repeat(32),
      REGISTRATION_MODE: 'open',
      ADMIN_EMAILS: 'Lucas@example.org, b@example.org',
      SMTP_URL: 'smtps://u:p@mail.example.org:465',
      MAIL_FROM: 'Kartei <noreply@example.org>',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'sec',
      APP_VERSION: '1.2.3+abc1234',
    });
    expect(c.port).toBe(8080);
    expect(c.baseUrl).toBe('https://kartei.amoplex.de');
    expect(c.adminEmails).toEqual(['lucas@example.org', 'b@example.org']);
    expect(c.google).toEqual({ clientId: 'id', clientSecret: 'sec' });
    expect(c.appVersion).toBe('1.2.3+abc1234');
  });

  it('reads <NAME>_FILE and strips trailing newlines only', () => {
    const c = loadConfig({
      ...base,
      DATABASE_URL: undefined,
      DATABASE_URL_FILE: file('db', 'postgres://kartei_app:pw@db/kartei\r\n'),
      AUTH_SECRET_FILE: file('auth', `  ${'y'.repeat(32)}\n\n`),
    });
    expect(c.databaseUrl).toBe('postgres://kartei_app:pw@db/kartei');
    expect(c.authSecret).toBe(`  ${'y'.repeat(32)}`);
  });

  it('treats empty variables and empty files as unset', () => {
    const c = loadConfig({
      ...base,
      PORT: '',
      BASE_URL: '',
      SMTP_URL_FILE: file('empty', '\n'),
      AUTH_SECRET: '',
      AUTH_SECRET_FILE: '',
    });
    expect(c.port).toBe(3000);
    expect(c.smtpUrl).toBeUndefined();
    expect(c.authSecret).toBeUndefined();
    expect(problems({ ...base, DATABASE_URL_FILE: file('empty2', ''), DATABASE_URL: '' })).toEqual([
      'DATABASE_URL is required',
    ]);
  });

  it('fails if value and file are both set', () => {
    expect(problems({ ...base, DATABASE_URL_FILE: file('x', 'whatever') })).toEqual([
      'DATABASE_URL and DATABASE_URL_FILE are both set, use only one',
    ]);
  });

  it('fails if the file is missing', () => {
    const p = problems({ ...base, AUTH_SECRET_FILE: join(dir, 'nope') });
    expect(p).toEqual(['AUTH_SECRET_FILE points to a file that does not exist or cannot be read']);
  });

  it('reports every missing required variable', () => {
    expect(problems({})).toEqual([
      'DATABASE_URL is required',
      'DATABASE_MIGRATION_URL is required',
      'TRUSTED_PROXIES is required',
    ]);
  });

  it.each([
    ['DATABASE_URL', 'mysql://kartei_app:pw@db/x'],
    ['DATABASE_URL', 'postgres://other:pw@db/x'],
    ['DATABASE_URL', 'postgres://kartei_app@db/x'],
    ['DATABASE_URL', 'not a url'],
    ['DATABASE_MIGRATION_URL', 'postgres://kartei_app:pw@db/x'],
    ['DATABASE_MIGRATION_URL', 'postgres://db/x'],
    ['TRUSTED_PROXIES', ' , '],
    ['TRUSTED_PROXIES', '10.0.0.0/40'],
    ['TRUSTED_PROXIES', 'proxy.local'],
    ['PORT', '0'],
    ['PORT', '65536'],
    ['PORT', '80a'],
    ['PORT', '1.5'],
    ['MEDIA_DIR', 'relative/path'],
    ['BASE_URL', 'http://example.org'],
    ['BASE_URL', 'https://example.org/app'],
    ['BASE_URL', 'kartei.amoplex.de'],
    ['AUTH_SECRET', 'short'],
    ['REGISTRATION_MODE', 'closed'],
    ['ADMIN_EMAILS', 'not-an-email'],
    ['ADMIN_EMAILS', 'a@example.org, nope'],
    ['SMTP_URL', 'http://mail'],
  ])('rejects invalid %s', (name, value) => {
    const p = problems({ ...base, [name]: value, MAIL_FROM: 'a@b.de' });
    expect(p.length).toBeGreaterThan(0);
    expect(p.join('\n')).toContain(name);
  });

  it('allows http://localhost for BASE_URL', () => {
    expect(loadConfig({ ...base, BASE_URL: 'http://localhost:3000' }).baseUrl).toBe(
      'http://localhost:3000',
    );
  });

  it('requires MAIL_FROM with SMTP_URL', () => {
    expect(problems({ ...base, SMTP_URL: 'smtp://mail:25' })).toEqual([
      'MAIL_FROM: is required when SMTP_URL is set',
    ]);
    expect(problems({ ...base, MAIL_FROM: 'a@b.de' })).toEqual([]);
  });

  it('requires both Google variables or none', () => {
    expect(problems({ ...base, GOOGLE_CLIENT_ID: 'id' })).toHaveLength(1);
    expect(problems({ ...base, GOOGLE_CLIENT_SECRET: 'id' })).toHaveLength(1);
  });

  it('defaults LOG_LEVEL to info and accepts the four levels', () => {
    expect(loadConfig({ ...base }).logLevel).toBe('info');
    for (const level of ['debug', 'info', 'warn', 'error'] as const) {
      expect(loadConfig({ ...base, LOG_LEVEL: level }).logLevel).toBe(level);
    }
  });

  it('rejects an invalid LOG_LEVEL naming the variable but not the value', () => {
    const p = problems({ ...base, LOG_LEVEL: 'verbose-xyz' });
    expect(p).toHaveLength(1);
    expect(p[0]).toContain('LOG_LEVEL');
    expect(p.join('\n')).not.toContain('verbose-xyz');
  });

  it('never leaks values in error messages', () => {
    const secret = 'topsecret-value-123';
    const p = problems({
      ...base,
      DATABASE_URL: `postgres://wrong:${secret}@db/x`,
      AUTH_SECRET: secret.slice(0, 10),
      PORT: secret,
      BASE_URL: secret,
      TRUSTED_PROXIES: secret,
      ADMIN_EMAILS: secret,
      SMTP_URL: secret,
      REGISTRATION_MODE: secret,
    });
    expect(p.length).toBeGreaterThanOrEqual(7);
    expect(p.join('\n')).not.toContain(secret);
    expect(p.join('\n')).not.toContain(secret.slice(0, 10));
    expect(new ConfigError(p).message).not.toContain(secret);
  });
});
