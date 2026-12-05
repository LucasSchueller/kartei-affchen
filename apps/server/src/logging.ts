import type { MigrationLogger } from '@kartei/db';
import { configWarnings, type Config } from './config.js';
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

/** Writes the operator hints of {@link configWarnings} as `warn <code>` lines (names only). */
export function logConfigWarnings(log: Logger, config: Config): void {
  for (const w of configWarnings(config)) {
    const at = w.indexOf(': ');
    if (at < 0) log.warn(w);
    else log.warn(w.slice(0, at), { detail: w.slice(at + 2) });
  }
}

/**
 * Database drivers put the SQL text and its parameters (addresses, tokens) into the message
 * (`Failed query: select ... params: a@b.c`) and the original error into `cause`. This keeps only
 * the name, the Postgres code and the stack frames.
 */
export function redactDbError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  if (!/Failed query|params:/.test(err.message)) return err;
  const out = new Error('Failed query (details removed)');
  out.name = err.name;
  if (err.stack !== undefined) {
    const at = err.stack.indexOf('\n    at ');
    out.stack = at < 0 ? '' : err.stack.slice(at);
  }
  let source: unknown = err;
  for (let i = 0; i < 5 && source instanceof Error; i++) {
    const code = (source as { code?: unknown }).code;
    if (typeof code === 'string') {
      (out as { code?: string }).code = code;
      break;
    }
    source = source.cause;
  }
  return out;
}
