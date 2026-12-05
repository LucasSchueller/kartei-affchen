import { serve } from '@hono/node-server';
import { checkDatabase, createDb, runMigrations, type MigrationLogger } from '@kartei/db';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { defaultWebRoot } from './web-root.js';

export interface StartOptions {
  logger?: MigrationLogger;
  accessLog?: (line: string) => void;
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

const consoleLogger: MigrationLogger = {
  info: (m) => {
    console.log(m);
  },
  warn: (m) => {
    console.warn(m);
  },
  error: (m) => {
    console.error(m);
  },
};

/**
 * Migrates the database (ADR 0002), then starts listening.
 * Throws `MigrationError` (no URLs or passwords in the message) if the migration fails.
 */
export async function startServer(
  config: Config,
  options: StartOptions = {},
): Promise<RunningServer> {
  await runMigrations({
    migrationUrl: config.databaseMigrationUrl,
    appUrl: config.databaseUrl,
    logger: options.logger ?? consoleLogger,
    ...(options.migrationConnectTimeoutMs === undefined
      ? {}
      : { connectTimeoutMs: options.migrationConnectTimeoutMs }),
  });

  const { pool } = createDb(config.databaseUrl);
  const app = createApp({
    checkDatabase: () => checkDatabase(pool),
    trustedProxies: config.trustedProxies,
    mediaDir: config.mediaDir,
    version: config.appVersion,
    webRoot: options.webRoot ?? defaultWebRoot(),
    ...(options.accessLog ? { accessLog: options.accessLog } : {}),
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
    return {
      port,
      pool,
      async close() {
        await new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
          if ('closeIdleConnections' in server) server.closeIdleConnections();
        });
        await pool.end().catch(() => undefined);
      },
    };
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
}
