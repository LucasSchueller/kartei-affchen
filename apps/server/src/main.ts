import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type Config } from './config.js';
import { ensureMediaDir } from './media-dir.js';
import { defaultWebRoot } from './web-root.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  let config: Config;
  try {
    config = loadConfig();
    await ensureMediaDir(config.mediaDir);
  } catch (err) {
    if (err instanceof ConfigError) console.error(err.message);
    else console.error(err instanceof Error ? err.message : 'startup failed');
    process.exit(1);
  }

  const app = createApp({
    // TODO: wire to packages/db (SELECT 1 on the runtime pool) in the follow-up task.
    checkDatabase: () => Promise.resolve({ ok: true }),
    trustedProxies: config.trustedProxies,
    mediaDir: config.mediaDir,
    version: config.appVersion,
    webRoot: defaultWebRoot(),
    accessLog: (line) => {
      console.log(line);
    },
  });

  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    console.log(`kartei-affchen ${config.appVersion} listening on port ${String(info.port)}`);
  });

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down`);
    const timer = setTimeout(() => {
      console.error('shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    server.close(() => {
      // Database pool is closed here once packages/db is wired in.
      process.exit(0);
    });
    if ('closeIdleConnections' in server) server.closeIdleConnections();
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

void main();
