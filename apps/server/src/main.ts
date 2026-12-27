import { ConfigError, loadConfig, type Config } from './config.js';
import { createServerLogger, logConfigWarnings, redactDbError } from './logging.js';
import { ensureMediaDir } from './media-dir.js';
import { startServer, type RunningServer } from './start.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  let config: Config;
  try {
    config = loadConfig();
    await ensureMediaDir(config.mediaDir);
  } catch (err) {
    // ConfigError messages name variables and rules only, never values.
    const early = createServerLogger('info');
    if (err instanceof ConfigError) early.error('invalid configuration', { detail: err.message });
    else early.error('startup failed', { err });
    process.exit(1);
  }

  const log = createServerLogger(config.logLevel);
  logConfigWarnings(log, config);
  // Without these Node prints the raw error, and a database error carries SQL and parameters.
  // The state is unknown afterwards, so the process ends and Docker starts it again.
  const crash = (kind: string) => (err: unknown) => {
    log.error(kind, { err: redactDbError(err) });
    process.exit(1);
  };
  process.on('uncaughtException', crash('uncaught exception'));
  process.on('unhandledRejection', crash('unhandled rejection'));
  let running: RunningServer;
  try {
    running = await startServer(config, { log });
  } catch (err) {
    // MigrationError messages carry only the step and the Postgres code, never URLs.
    log.error('startup failed', { err: redactDbError(err) });
    process.exit(1);
  }
  log.info('listening', { version: config.appVersion, port: running.port });

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    log.info('shutting down', { signal });
    const timer = setTimeout(() => {
      log.error('shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    running.close().then(
      () => process.exit(0),
      (err: unknown) => {
        log.error('shutdown failed', { err: redactDbError(err) });
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

void main();
