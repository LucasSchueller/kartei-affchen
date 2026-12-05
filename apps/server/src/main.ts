import { ConfigError, loadConfig, type Config } from './config.js';
import { ensureMediaDir } from './media-dir.js';
import { startServer, type RunningServer } from './start.js';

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

  let running: RunningServer;
  try {
    running = await startServer(config, {
      accessLog: (line) => {
        console.log(line);
      },
    });
  } catch (err) {
    // MigrationError messages carry only the step and the Postgres code, never URLs.
    console.error(err instanceof Error ? err.message : 'startup failed');
    process.exit(1);
  }
  console.log(`kartei-affchen ${config.appVersion} listening on port ${String(running.port)}`);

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
    void running.close().then(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

void main();
