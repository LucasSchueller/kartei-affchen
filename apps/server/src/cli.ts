import { pathToFileURL } from 'node:url';
import { createAuth, createSmtpMailer, type AuthService } from '@kartei/auth';
import { createDb } from '@kartei/db';
import { ConfigError, loadConfig } from './config.js';
import { createServerLogger } from './logging.js';

export interface CliDeps {
  auth: Pick<AuthService, 'createResetLink'> & {
    admin: Pick<AuthService['admin'], 'createInvitation' | 'unlockUser'>;
  };
  /** Prints a line to stdout (only ever the link). */
  out(line: string): void;
  /** Prints a line to stderr (messages without secrets). */
  err(line: string): void;
}

const USAGE = 'usage: node dist/cli.js invite|reset-link|unlock <email>';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `node dist/cli.js invite|reset-link|unlock <email>`. Prints only the link on stdout.
 * Exit codes: 0 done, 1 failed (unknown account, open invitation ...), 2 wrong usage.
 */
export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const [command, email, ...rest] = argv;
  if (command !== 'invite' && command !== 'reset-link' && command !== 'unlock') {
    deps.err(USAGE);
    return 2;
  }
  if (email === undefined || rest.length > 0 || email.length > 254 || !EMAIL.test(email)) {
    deps.err(`${USAGE}\nexpected exactly one valid email address`);
    return 2;
  }
  if (command === 'invite') {
    const res = await deps.auth.admin.createInvitation(email, null);
    if (!res.ok) {
      deps.err(
        res.error === 'email_taken'
          ? 'an account or an open invitation exists for this address'
          : `invitation failed: ${res.error}`,
      );
      return 1;
    }
    if (res.value.link === null) {
      deps.err('the invitation was mailed, no link to print');
      return 1;
    }
    deps.out(res.value.link);
    return 0;
  }
  if (command === 'reset-link') {
    const link = await deps.auth.createResetLink(email);
    if (link === null) {
      deps.err('no account for this address');
      return 1;
    }
    deps.out(link);
    return 0;
  }
  if (!(await deps.auth.admin.unlockUser({ email }, null))) {
    deps.err('no account for this address');
    return 1;
  }
  return 0;
}

async function main(argv: readonly string[]): Promise<number> {
  // Works without ACCOUNTS_ENABLED: the first admin is created before accounts go live.
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`${err instanceof ConfigError ? err.message : 'invalid configuration'}\n`);
    return 1;
  }
  if (config.auth === null) {
    process.stderr.write(`missing configuration: ${config.authMissing.join(', ')}\n`);
    return 1;
  }
  const { pool, db } = createDb(config.databaseUrl, 2);
  try {
    try {
      const res = await pool.query<{ ok: boolean }>(
        `SELECT to_regclass('auth_invitation') IS NOT NULL AS ok`,
      );
      if (res.rows[0]?.ok !== true) throw new Error('not migrated');
    } catch {
      process.stderr.write(
        'the database is not reachable or not migrated, start the server once first\n',
      );
      return 1;
    }
    // Logs go to stderr so that stdout carries only the link; no mailer: links are printed.
    const log = createServerLogger(config.logLevel, (line) => process.stderr.write(`${line}\n`));
    const auth = createAuth({
      db,
      baseUrl: config.auth.baseUrl,
      secret: config.auth.secret,
      registrationMode: config.registrationMode,
      adminEmails: config.auth.adminEmails,
      log: log.child({ scope: 'auth' }),
      mediaDir: config.mediaDir,
      mailer: createSmtpMailer(undefined, ''),
      sendResetLink: null,
    });
    return await runCli(argv, {
      auth,
      out: (line) => process.stdout.write(`${line}\n`),
      err: (line) => process.stderr.write(`${line}\n`),
    });
  } catch {
    process.stderr.write('the command failed\n');
    return 1;
  } finally {
    await pool.end().catch(() => process.stderr.write('closing the database pool failed\n'));
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
