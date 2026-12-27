import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { Level } from '@kartei/log';
import { z } from 'zod';
import { createTrustMatcher } from './ip.js';

/** Every variable the server knows. Each one can also be given as `<NAME>_FILE`. */
export const CONFIG_VARIABLES = [
  'DATABASE_URL',
  'DATABASE_MIGRATION_URL',
  'TRUSTED_PROXIES',
  'PORT',
  'MEDIA_DIR',
  'MEDIA_MAX_FILE_MB',
  'MEDIA_QUOTA_MB',
  'EXAMPLES_DIR',
  'BASE_URL',
  'AUTH_SECRET',
  'ACCOUNTS_ENABLED',
  'CONNECTOR_ENABLED',
  'REGISTRATION_MODE',
  'ADMIN_EMAILS',
  'SMTP_URL',
  'MAIL_FROM',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'LEGAL_IMPRINT',
  'LEGAL_PRIVACY',
  'APP_VERSION',
  'LOG_LEVEL',
] as const;

export const RUNTIME_DB_USER = 'kartei_app';

/** Longest accepted legal text in bytes (`LEGAL_IMPRINT`, `LEGAL_PRIVACY`). */
export const LEGAL_MAX_BYTES = 64 * 1024;

/** Options of {@link loadConfig}. */
export interface LoadConfigOptions {
  /**
   * Stage 2 of ADR 0012: `BASE_URL`, `AUTH_SECRET` and `ADMIN_EMAILS` become mandatory.
   * Default `false`: without them accounts stay off and the app still starts.
   */
  requireAuth?: boolean;
}

/** Account settings, present only if `BASE_URL`, `AUTH_SECRET` and `ADMIN_EMAILS` are all set. */
export interface AuthConfig {
  baseUrl: string;
  secret: string;
  adminEmails: string[];
}

export interface Config {
  databaseUrl: string;
  databaseMigrationUrl: string;
  trustedProxies: string[];
  port: number;
  mediaDir: string;
  /** Largest single media file in MB (`MEDIA_MAX_FILE_MB`, ADR 0018 section 4). */
  mediaMaxFileMb: number;
  /** Media storage per user in MB, `0` = unlimited (`MEDIA_QUOTA_MB`, ADR 0018 section 4). */
  mediaQuotaMb: number;
  /** Folder with example decks (`EXAMPLES_DIR`, ADR 0025); `null` offers none. */
  examplesDir: string | null;
  /** Public origin from `BASE_URL`, also set if accounts are off. */
  baseUrl: string | undefined;
  /** `null` while one of the three account variables is missing (accounts off). */
  auth: AuthConfig | null;
  /**
   * `ACCOUNTS_ENABLED=true`. The routes are only registered if this is set and `auth` is not
   * null, so a server that already has the account variables stays off until released.
   */
  accountsEnabled: boolean;
  /** Connector for Claude (ADR 0029); has no effect while accounts are off. */
  connectorEnabled: boolean;
  /** Names of the account variables that are missing (empty if `auth` is set). */
  authMissing: string[];
  registrationMode: 'invite' | 'open';
  smtpUrl: string | undefined;
  mailFrom: string | undefined;
  /** Present only if `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set (ADR 0020). */
  google: { clientId: string; clientSecret: string } | undefined;
  /** Name of the missing Google variable when only one is set (Google stays off, no error). */
  googleMissing: string | null;
  /** Operator texts (Markdown) for the legal pages; `null` if not provided. */
  legal: { imprint: string | null; privacy: string | null };
  appVersion: string;
  logLevel: Level;
}

/** Thrown for any invalid configuration. Messages contain variable names and rules only, never values. */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

type RawValues = Partial<Record<(typeof CONFIG_VARIABLES)[number], string>>;

/** Resolves `<NAME>` / `<NAME>_FILE`. Empty values count as unset. */
function resolveVariables(env: NodeJS.ProcessEnv): { values: RawValues; problems: string[] } {
  const values: RawValues = {};
  const problems: string[] = [];
  for (const name of CONFIG_VARIABLES) {
    const direct = env[name];
    const filePath = env[`${name}_FILE`];
    const hasDirect = direct !== undefined && direct.trim() !== '';
    const hasFile = filePath !== undefined && filePath.trim() !== '';
    if (hasDirect && hasFile) {
      problems.push(`${name} and ${name}_FILE are both set, use only one`);
      continue;
    }
    if (hasFile) {
      let content: string;
      try {
        content = readFileSync(filePath, 'utf8');
      } catch {
        problems.push(`${name}_FILE points to a file that does not exist or cannot be read`);
        continue;
      }
      content = content.replace(/[\r\n]+$/, '');
      if (content.trim() !== '') values[name] = content;
    } else if (hasDirect) {
      values[name] = direct;
    }
  }
  return { values, problems };
}

const csv = (s: string): string[] =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '');

function parseUrl(s: string): URL | null {
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

const databaseUrl = (name: string, runtime: boolean) =>
  z.string({ error: `${name} is required` }).superRefine((s, ctx) => {
    const url = parseUrl(s);
    if (!url || (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:')) {
      ctx.addIssue({ code: 'custom', message: 'must be a postgres:// or postgresql:// URL' });
      return;
    }
    const user = decodeURIComponent(url.username);
    if (runtime && user !== RUNTIME_DB_USER) {
      ctx.addIssue({ code: 'custom', message: `user must be "${RUNTIME_DB_USER}"` });
    }
    if (!runtime && (user === '' || user === RUNTIME_DB_USER)) {
      ctx.addIssue({
        code: 'custom',
        message: `must name the owner role, not "${RUNTIME_DB_USER}"`,
      });
    }
    if (runtime && url.password === '') {
      ctx.addIssue({ code: 'custom', message: 'password must not be empty' });
    }
  });

const optionalText = z.string().optional();

const legalText = z
  .string()
  .optional()
  .refine((s) => s === undefined || Buffer.byteLength(s, 'utf8') <= LEGAL_MAX_BYTES, {
    error: `must be at most ${LEGAL_MAX_BYTES / 1024} KB`,
  });

/** Whole number of MB; `min` 1 for sizes that must exist, 0 where it means "unlimited". */
const megabytes = (fallback: number, min: number) =>
  z
    .string()
    .optional()
    .transform((s, ctx) => {
      if (s === undefined) return fallback;
      const t = s.trim();
      const n = Number(t);
      if (!/^\d+$/.test(t) || !Number.isSafeInteger(n) || n < min) {
        ctx.addIssue({
          code: 'custom',
          message:
            min === 0
              ? 'must be a whole number of MB, 0 or more'
              : 'must be a whole number of MB, 1 or more',
        });
        return z.NEVER;
      }
      return n;
    });

const schema = z
  .object({
    DATABASE_URL: databaseUrl('DATABASE_URL', true),
    DATABASE_MIGRATION_URL: databaseUrl('DATABASE_MIGRATION_URL', false),
    TRUSTED_PROXIES: z.string({ error: 'TRUSTED_PROXIES is required' }).transform((s, ctx) => {
      const entries = csv(s);
      if (entries.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'needs at least one IP address or CIDR network' });
        return z.NEVER;
      }
      try {
        createTrustMatcher(entries);
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: 'contains an entry that is not a valid IPv4/IPv6 address or CIDR network',
        });
        return z.NEVER;
      }
      return entries;
    }),
    PORT: z
      .string()
      .optional()
      .transform((s, ctx) => {
        if (s === undefined) return 3000;
        const n = Number(s);
        if (!/^\d+$/.test(s.trim()) || n < 1 || n > 65535) {
          ctx.addIssue({ code: 'custom', message: 'must be an integer from 1 to 65535' });
          return z.NEVER;
        }
        return n;
      }),
    MEDIA_DIR: z
      .string()
      .optional()
      .transform((s) => s ?? '/data/media')
      .refine((s) => isAbsolute(s), { error: 'must be an absolute path' }),
    MEDIA_MAX_FILE_MB: megabytes(32, 1),
    MEDIA_QUOTA_MB: megabytes(2048, 0),
    EXAMPLES_DIR: optionalText.refine((s) => s === undefined || isAbsolute(s), {
      error: 'must be an absolute path',
    }),
    BASE_URL: optionalText.transform((s, ctx) => {
      if (s === undefined) return undefined;
      const url = parseUrl(s);
      const local = url?.protocol === 'http:' && url.hostname === 'localhost';
      const ok =
        url !== null &&
        (url.protocol === 'https:' || local) &&
        url.pathname === '/' &&
        url.search === '' &&
        url.hash === '' &&
        url.username === '';
      if (!ok || url === null) {
        ctx.addIssue({
          code: 'custom',
          message: 'must be https://… or http://localhost…, without path',
        });
        return z.NEVER;
      }
      return url.origin;
    }),
    AUTH_SECRET: optionalText.refine((s) => s === undefined || s.length >= 32, {
      error: 'must be at least 32 characters',
    }),
    ACCOUNTS_ENABLED: z
      .string()
      .optional()
      .transform((s, ctx) => {
        if (s === undefined) return false;
        const v = s.trim().toLowerCase();
        if (v === 'true') return true;
        if (v === 'false') return false;
        ctx.addIssue({ code: 'custom', message: 'must be "true" or "false"' });
        return z.NEVER;
      }),
    CONNECTOR_ENABLED: z
      .string()
      .optional()
      .transform((s, ctx) => {
        if (s === undefined) return true;
        const v = s.trim().toLowerCase();
        if (v === 'true') return true;
        if (v === 'false') return false;
        ctx.addIssue({ code: 'custom', message: 'must be "true" or "false"' });
        return z.NEVER;
      }),
    REGISTRATION_MODE: z
      .enum(['invite', 'open'], { error: 'must be "invite" or "open"' })
      .default('invite'),
    ADMIN_EMAILS: optionalText.transform((s, ctx) => {
      if (s === undefined) return undefined;
      const list = csv(s).map((e) => e.toLowerCase());
      if (list.length === 0 || !list.every((e) => z.email().safeParse(e).success)) {
        ctx.addIssue({
          code: 'custom',
          message: 'must be a comma-separated list of valid email addresses',
        });
        return z.NEVER;
      }
      return list;
    }),
    SMTP_URL: optionalText.refine(
      (s) => {
        if (s === undefined) return true;
        const url = parseUrl(s);
        return url !== null && (url.protocol === 'smtp:' || url.protocol === 'smtps:');
      },
      { error: 'must be an smtp:// or smtps:// URL' },
    ),
    MAIL_FROM: optionalText,
    GOOGLE_CLIENT_ID: optionalText,
    GOOGLE_CLIENT_SECRET: optionalText,
    LEGAL_IMPRINT: legalText,
    LEGAL_PRIVACY: legalText,
    APP_VERSION: z
      .string()
      .optional()
      .transform((s) => s ?? '0.0.0-dev'),
    LOG_LEVEL: z
      .enum(['debug', 'info', 'warn', 'error'], {
        error: 'must be one of "debug", "info", "warn", "error"',
      })
      .default('info'),
  })
  .superRefine((v, ctx) => {
    if (v.SMTP_URL !== undefined && v.MAIL_FROM === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_FROM'],
        message: 'is required when SMTP_URL is set',
      });
    }
  });

/** Loads and validates the configuration. Throws {@link ConfigError}; the message never contains values. */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: LoadConfigOptions = {},
): Config {
  const { values, problems } = resolveVariables(env);
  if (problems.length > 0) throw new ConfigError(problems);

  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((i) => {
        const name = i.path.join('.');
        return name === '' || i.message.startsWith(name) ? i.message : `${name}: ${i.message}`;
      }),
    );
  }
  const v = parsed.data;
  const authMissing = [
    v.BASE_URL === undefined ? 'BASE_URL' : null,
    v.AUTH_SECRET === undefined ? 'AUTH_SECRET' : null,
    v.ADMIN_EMAILS === undefined ? 'ADMIN_EMAILS' : null,
  ].filter((n): n is string => n !== null);
  if (options.requireAuth === true && authMissing.length > 0) {
    throw new ConfigError(authMissing.map((n) => `${n} is required`));
  }
  const auth: AuthConfig | null =
    v.BASE_URL !== undefined && v.AUTH_SECRET !== undefined && v.ADMIN_EMAILS !== undefined
      ? { baseUrl: v.BASE_URL, secret: v.AUTH_SECRET, adminEmails: v.ADMIN_EMAILS }
      : null;
  return {
    databaseUrl: v.DATABASE_URL,
    databaseMigrationUrl: v.DATABASE_MIGRATION_URL,
    trustedProxies: v.TRUSTED_PROXIES,
    port: v.PORT,
    mediaDir: v.MEDIA_DIR,
    mediaMaxFileMb: v.MEDIA_MAX_FILE_MB,
    mediaQuotaMb: v.MEDIA_QUOTA_MB,
    examplesDir: v.EXAMPLES_DIR ?? null,
    baseUrl: v.BASE_URL,
    auth,
    accountsEnabled: v.ACCOUNTS_ENABLED,
    connectorEnabled: v.CONNECTOR_ENABLED,
    authMissing,
    registrationMode: v.REGISTRATION_MODE,
    smtpUrl: v.SMTP_URL,
    mailFrom: v.MAIL_FROM,
    google:
      v.GOOGLE_CLIENT_ID !== undefined && v.GOOGLE_CLIENT_SECRET !== undefined
        ? { clientId: v.GOOGLE_CLIENT_ID, clientSecret: v.GOOGLE_CLIENT_SECRET }
        : undefined,
    googleMissing:
      v.GOOGLE_CLIENT_ID !== undefined && v.GOOGLE_CLIENT_SECRET === undefined
        ? 'GOOGLE_CLIENT_SECRET'
        : v.GOOGLE_CLIENT_ID === undefined && v.GOOGLE_CLIENT_SECRET !== undefined
          ? 'GOOGLE_CLIENT_ID'
          : null,
    legal: { imprint: v.LEGAL_IMPRINT ?? null, privacy: v.LEGAL_PRIVACY ?? null },
    appVersion: v.APP_VERSION,
    logLevel: v.LOG_LEVEL,
  };
}

/**
 * Operator hints for the start log, each `"<code>: <detail>"` or just `"<code>"`.
 * Names only, never values.
 */
export function configWarnings(c: Config): string[] {
  const out: string[] = [];
  if (c.auth === null) out.push(`auth.disabled: ${c.authMissing.join(', ')} missing`);
  else if (!c.accountsEnabled)
    out.push('accounts.off: set ACCOUNTS_ENABLED=true to switch them on');
  if (
    c.baseUrl?.startsWith('https:') === true &&
    (c.legal.imprint === null || c.legal.privacy === null)
  ) {
    const missing = [
      c.legal.imprint === null ? 'LEGAL_IMPRINT' : null,
      c.legal.privacy === null ? 'LEGAL_PRIVACY' : null,
    ].filter((n) => n !== null);
    out.push(`legal.missing: ${missing.join(', ')}`);
  }
  if (c.googleMissing !== null) {
    out.push(`google.off: ${c.googleMissing} is missing, Google sign-in stays off`);
  }
  if (c.registrationMode === 'open' && c.smtpUrl === undefined) {
    out.push('registration.open_without_mail: addresses are not verified without SMTP_URL');
  }
  return out;
}
