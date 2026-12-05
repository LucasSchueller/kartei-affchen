import type { MigrationLogger } from '@kartei/db';
import { createLogger, jsonLineSink, type Level, type Logger } from '@kartei/log';

/** JSON lines on stdout, collected by Docker (ADR 0009). */
export function createServerLogger(
  level: Level,
  write: (line: string) => void = (line) => {
    process.stdout.write(`${line}\n`);
  },
): Logger {
  return createLogger({ scope: 'server', level, sinks: [jsonLineSink(write)] });
}

/** A logger that drops everything (default for tests and embedding). */
export function silentLogger(): Logger {
  return createLogger({ scope: 'server', level: 'error', sinks: [] });
}

/** Adapts the migration runner's text messages; the free text goes into a scrubbed field. */
export function migrationLogger(log: Logger): MigrationLogger {
  const m = log.child({ scope: 'migrate' });
  return {
    info: (detail) => {
      m.info('migration', { detail });
    },
    warn: (detail) => {
      m.warn('migration', { detail });
    },
    error: (detail) => {
      m.error('migration failed', { detail });
    },
  };
}
