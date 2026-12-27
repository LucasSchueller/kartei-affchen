import { serve } from '@hono/node-server';
import { createAuth, createSmtpMailer, type AuthService } from '@kartei/auth';
import { checkDatabase, createDb, runMigrations } from '@kartei/db';
import type { Logger } from '@kartei/log';
import { createApp } from './app.js';
import { adminRoutes } from './admin/routes.js';
import { createAuthRoutes } from './auth/routes.js';
import type { Config } from './config.js';
import { connectorRoutes } from './connector/routes.js';
import { exampleRoutes } from './examples.js';
import { legalRoutes } from './legal.js';
import { migrationLogger, silentLogger } from './logging.js';
import { cleanupUnusedMedia, expireStaleUploads } from './media/cleanup.js';
import { createMediaRoutes, mediaLimits } from './media/routes.js';
import { purgeDecidedProposals } from './connector/proposals.js';
import { startMaintenance } from './maintenance.js';
import { createSyncService } from './sync/service.js';
import { syncRoutes } from './sync/routes.js';
import { defaultWebRoot } from './web-root.js';

/** Deleted sync records are reduced to tombstones after this many days (ADR 0017 section 7). */
const TOMBSTONE_DAYS = 90;

export interface StartOptions {
  /** Structured logger; defaults to a silent one. */
  log?: Logger;
  /** Overrides the web root (tests). */
  webRoot?: string;
  /** Overrides the HTTP port of the config, 0 picks a free one (tests). */
  port?: number;
  /** Overrides the database timeout of `/gesund` (tests). */
  databaseTimeoutMs?: number;
  /** Retry window for the first migration connection (tests). */
  migrationConnectTimeoutMs?: number;
}

export interface RunningServer {
  port: number;
  /** Runtime pool (role kartei_app). */
  pool: ReturnType<typeof createDb>['pool'];
  /** Stops accepting connections, then closes the pool. */
  close(): Promise<void>;
}

/**
 * Migrates the database (ADR 0002), then starts listening.
 * Throws `MigrationError` (no URLs or passwords in the message) if the migration fails.
 */
export async function startServer(
  config: Config,
  options: StartOptions = {},
): Promise<RunningServer> {
  const log = options.log ?? silentLogger();
  await runMigrations({
    migrationUrl: config.databaseMigrationUrl,
    appUrl: config.databaseUrl,
    logger: migrationLogger(log),
    ...(options.migrationConnectTimeoutMs === undefined
      ? {}
      : { connectTimeoutMs: options.migrationConnectTimeoutMs }),
  });

  const { pool, db } = createDb(config.databaseUrl, undefined, (code) => {
    log.warn('database.connection_lost', { code: code ?? null });
  });
  // Accounts need the explicit switch and the complete configuration (ADR 0012, stage 1).
  const authConfig = config.accountsEnabled ? config.auth : null;
  const auth: AuthService | null =
    authConfig === null
      ? null
      : createAuth({
          db,
          baseUrl: authConfig.baseUrl,
          secret: authConfig.secret,
          registrationMode: config.registrationMode,
          adminEmails: authConfig.adminEmails,
          log: log.child({ scope: 'auth' }),
          mediaDir: config.mediaDir,
          // Empty SMTP_URL: disabled mailer, the admin gets copyable links.
          mailer: createSmtpMailer(config.smtpUrl, config.mailFrom ?? ''),
          google: config.google ?? null,
        });
  const sync = createSyncService(db);
  const app = createApp({
    checkDatabase: () => checkDatabase(pool),
    trustedProxies: config.trustedProxies,
    ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
    mediaDir: config.mediaDir,
    version: config.appVersion,
    webRoot: options.webRoot ?? defaultWebRoot(),
    log,
    accounts: auth !== null,
    configure: (a) => {
      a.route('/', legalRoutes(config.legal));
      if (auth === null) return;
      a.route(
        '/',
        createAuthRoutes(auth, {
          registrationMode: config.registrationMode,
          mail: config.smtpUrl !== undefined,
          connector: config.connectorEnabled,
        }),
      );
      a.route('/', adminRoutes(auth));
      a.route('/', syncRoutes(auth, db, sync));
      a.route('/', exampleRoutes(auth, config.examplesDir));
      a.route(
        '/',
        createMediaRoutes(auth, {
          db,
          mediaDir: config.mediaDir,
          ...mediaLimits(config.mediaMaxFileMb, config.mediaQuotaMb),
          log: log.child({ scope: 'media' }),
        }),
      );
      if (config.connectorEnabled && authConfig !== null) {
        a.route(
          '/',
          connectorRoutes(auth, {
            db,
            baseUrl: authConfig.baseUrl,
            version: config.appVersion,
            log: log.child({ scope: 'connector' }),
          }),
        );
      }
    },
    ...(options.databaseTimeoutMs === undefined
      ? {}
      : { databaseTimeoutMs: options.databaseTimeoutMs }),
  });

  let server: ReturnType<typeof serve>;
  try {
    const port = await new Promise<number>((resolve, reject) => {
      server = serve({ fetch: app.fetch, port: options.port ?? config.port }, (info) => {
        resolve(info.port);
      });
      server.once('error', reject);
    });
    const maintenance =
      auth === null
        ? null
        : startMaintenance(auth, log.child({ scope: 'auth' }), {
            tasks: [
              { name: 'sync.purge_deleted', run: () => sync.purgeDeleted(TOMBSTONE_DAYS) },
              { name: 'connector.purge_decided', run: () => purgeDecidedProposals(db) },
              { name: 'media.expire_uploads', run: () => expireStaleUploads(db, config.mediaDir) },
              {
                name: 'media.cleanup_unused',
                run: async () => (await cleanupUnusedMedia(db, config.mediaDir)).deleted,
              },
            ],
          });
    return {
      port,
      pool,
      async close() {
        maintenance?.stop();
        await new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
          if ('closeIdleConnections' in server) server.closeIdleConnections();
        });
        await pool.end().catch(() => log.warn('closing the database pool failed'));
      },
    };
  } catch (err) {
    await pool.end().catch(() => log.warn('closing the database pool failed'));
    throw err;
  }
}
