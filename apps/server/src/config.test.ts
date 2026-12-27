import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigError, configWarnings, LEGAL_MAX_BYTES, loadConfig } from './config.js';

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
      mediaMaxFileMb: 32,
      mediaQuotaMb: 2048,
      examplesDir: null,
      registrationMode: 'invite',
      appVersion: '0.0.0-dev',
      trustedProxies: ['172.18.0.0/16', '::1'],
      baseUrl: undefined,
      auth: null,
      authMissing: ['BASE_URL', 'AUTH_SECRET', 'ADMIN_EMAILS'],
      legal: { imprint: null, privacy: null },
      google: undefined,
      googleMissing: null,
    });
  });

  it('parses all optional variables', () => {
    const c = loadConfig({
      ...base,
      PORT: '8080',
      MEDIA_DIR: '/srv/media',
      MEDIA_MAX_FILE_MB: '64',
      MEDIA_QUOTA_MB: '0',
      EXAMPLES_DIR: '/data/beispiele',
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
    expect(c.mediaMaxFileMb).toBe(64);
    expect(c.mediaQuotaMb).toBe(0);
    expect(c.examplesDir).toBe('/data/beispiele');
    expect(c.baseUrl).toBe('https://kartei.amoplex.de');
    expect(c.auth).toEqual({
      baseUrl: 'https://kartei.amoplex.de',
      secret: 'x'.repeat(32),
      adminEmails: ['lucas@example.org', 'b@example.org'],
    });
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
    expect(c.authMissing).toEqual(['BASE_URL', 'ADMIN_EMAILS']);
    expect(c.auth).toBeNull();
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
    expect(c.authMissing).toContain('AUTH_SECRET');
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
    ['MEDIA_MAX_FILE_MB', '0'],
    ['MEDIA_MAX_FILE_MB', '-1'],
    ['MEDIA_MAX_FILE_MB', '1.5'],
    ['MEDIA_MAX_FILE_MB', '32MB'],
    ['MEDIA_QUOTA_MB', '-1'],
    ['EXAMPLES_DIR', 'beispiele'],
    ['MEDIA_QUOTA_MB', '2.5'],
    ['MEDIA_QUOTA_MB', 'unlimited'],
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

  it('offers the connector unless CONNECTOR_ENABLED is false', () => {
    expect(loadConfig(base).connectorEnabled).toBe(true);
    expect(loadConfig({ ...base, CONNECTOR_ENABLED: 'false' }).connectorEnabled).toBe(false);
    expect(problems({ ...base, CONNECTOR_ENABLED: 'vielleicht' })).toHaveLength(1);
  });

  it('requires MAIL_FROM with SMTP_URL', () => {
    expect(problems({ ...base, SMTP_URL: 'smtp://mail:25' })).toEqual([
      'MAIL_FROM: is required when SMTP_URL is set',
    ]);
    expect(problems({ ...base, MAIL_FROM: 'a@b.de' })).toEqual([]);
  });

  it('switches Google off, without an error, when only one of its variables is set', () => {
    const noSecret = loadConfig({ ...base, GOOGLE_CLIENT_ID: 'id' });
    expect(noSecret.google).toBeUndefined();
    expect(configWarnings(noSecret)).toContain(
      'google.off: GOOGLE_CLIENT_SECRET is missing, Google sign-in stays off',
    );
    const noId = loadConfig({ ...base, GOOGLE_CLIENT_SECRET: 'sec' });
    expect(noId.google).toBeUndefined();
    expect(configWarnings(noId)).toContain(
      'google.off: GOOGLE_CLIENT_ID is missing, Google sign-in stays off',
    );
    const both = loadConfig({ ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec' });
    expect(both.google).toEqual({ clientId: 'id', clientSecret: 'sec' });
    expect(configWarnings(both).some((w) => w.startsWith('google.off'))).toBe(false);
  });

  it('reads the Google secret from GOOGLE_CLIENT_SECRET_FILE', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kartei-google-'));
    try {
      const file = join(dir, 'secret');
      writeFileSync(file, 'from-file\n');
      const c = loadConfig({ ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET_FILE: file });
      expect(c.google).toEqual({ clientId: 'id', clientSecret: 'from-file' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

describe('account variables (ADR 0012, two stages)', () => {
  const accounts = {
    BASE_URL: 'https://kartei.example.org',
    AUTH_SECRET: 'z'.repeat(32),
    ADMIN_EMAILS: 'admin@example.org',
  };

  it('starts without them (stage 1) and warns with the names', () => {
    const c = loadConfig(base);
    expect(c.auth).toBeNull();
    expect(configWarnings(c)).toEqual([
      'auth.disabled: BASE_URL, AUTH_SECRET, ADMIN_EMAILS missing',
    ]);
  });

  it('keeps accounts off if only some variables are set', () => {
    const c = loadConfig({ ...base, BASE_URL: accounts.BASE_URL });
    expect(c.auth).toBeNull();
    expect(configWarnings(c)[0]).toBe('auth.disabled: AUTH_SECRET, ADMIN_EMAILS missing');
  });

  it('enables accounts when all three are set, also via _FILE', () => {
    const c = loadConfig({
      ...base,
      BASE_URL: accounts.BASE_URL,
      ADMIN_EMAILS: accounts.ADMIN_EMAILS,
      AUTH_SECRET_FILE: file('auth2', `${accounts.AUTH_SECRET}\n`),
    });
    expect(c.auth?.secret).toBe(accounts.AUTH_SECRET);
    expect(configWarnings(c).some((w) => w.startsWith('auth.disabled'))).toBe(false);
  });

  it('switches accounts on only with ACCOUNTS_ENABLED, and hints while complete but off', () => {
    const full = { ...base, ...accounts };
    const off = loadConfig(full);
    expect(off.accountsEnabled).toBe(false);
    expect(configWarnings(off)).toContain(
      'accounts.off: set ACCOUNTS_ENABLED=true to switch them on',
    );
    const on = loadConfig({ ...full, ACCOUNTS_ENABLED: 'TRUE' });
    expect(on.accountsEnabled).toBe(true);
    expect(configWarnings(on).some((w) => w.startsWith('accounts.off'))).toBe(false);
    expect(() => loadConfig({ ...full, ACCOUNTS_ENABLED: 'yes' })).toThrow(/ACCOUNTS_ENABLED/);
  });

  it('fails in stage 2 (requireAuth) naming the missing variables, no values', () => {
    let error: unknown;
    try {
      loadConfig({ ...base, AUTH_SECRET: accounts.AUTH_SECRET }, { requireAuth: true });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).problems).toEqual([
      'BASE_URL is required',
      'ADMIN_EMAILS is required',
    ]);
    expect((error as ConfigError).message).not.toContain(accounts.AUTH_SECRET);
    expect(loadConfig({ ...base, ...accounts }, { requireAuth: true }).auth).not.toBeNull();
  });
});

describe('legal texts and warnings', () => {
  it('reads LEGAL_*_FILE and plain values', () => {
    const c = loadConfig({
      ...base,
      LEGAL_IMPRINT_FILE: file('imprint.md', '# Impressum\n\nText\n'),
      LEGAL_PRIVACY: '# Datenschutz',
    });
    expect(c.legal).toEqual({ imprint: '# Impressum\n\nText', privacy: '# Datenschutz' });
  });

  it('rejects texts above 64 KB but accepts exactly the limit', () => {
    const ok = loadConfig({
      ...base,
      LEGAL_IMPRINT_FILE: file('big-ok', 'a'.repeat(LEGAL_MAX_BYTES)),
    });
    expect(ok.legal.imprint).toHaveLength(LEGAL_MAX_BYTES);
    const p = problems({ ...base, LEGAL_PRIVACY_FILE: file('big', 'ä'.repeat(LEGAL_MAX_BYTES)) });
    expect(p).toEqual(['LEGAL_PRIVACY: must be at most 64 KB']);
  });

  it('warns about missing legal texts only for an https BASE_URL', () => {
    const https = loadConfig({ ...base, BASE_URL: 'https://kartei.example.org' });
    expect(configWarnings(https)).toContain('legal.missing: LEGAL_IMPRINT, LEGAL_PRIVACY');
    const half = loadConfig({
      ...base,
      BASE_URL: 'https://kartei.example.org',
      LEGAL_IMPRINT: 'x',
    });
    expect(configWarnings(half)).toContain('legal.missing: LEGAL_PRIVACY');
    const local = loadConfig({ ...base, BASE_URL: 'http://localhost:3000' });
    expect(configWarnings(local).some((w) => w.startsWith('legal.missing'))).toBe(false);
  });

  it('warns about open registration without a mail provider', () => {
    const open = loadConfig({ ...base, REGISTRATION_MODE: 'open' });
    expect(configWarnings(open).some((w) => w.startsWith('registration.open_without_mail'))).toBe(
      true,
    );
    const withMail = loadConfig({
      ...base,
      REGISTRATION_MODE: 'open',
      SMTP_URL: 'smtp://mail:25',
      MAIL_FROM: 'a@b.de',
    });
    expect(configWarnings(withMail).some((w) => w.startsWith('registration'))).toBe(false);
  });
});
