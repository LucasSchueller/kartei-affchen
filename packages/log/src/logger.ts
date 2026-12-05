import {
  DEFAULT_REDACT,
  REDACTED,
  sanitizeValue,
  scrubString,
  serializeError,
} from './sanitize.js';
import type { Fields, Level, LogEntry, Logger, LogSink } from './types.js';

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LoggerOptions {
  scope: string;
  level: Level;
  sinks: readonly LogSink[];
  clock?: () => Date;
  redact?: (key: string) => boolean;
}

function build(o: LoggerOptions, scope: string, bound: Record<string, unknown>): Logger {
  const redact = o.redact ?? DEFAULT_REDACT;
  const clock = o.clock ?? (() => new Date());
  const min = ORDER[o.level];

  const emitUnsafe = (level: Level, msg: string, f?: Record<string, unknown>): void => {
    if (ORDER[level] < min) return;
    const { err, ...rest } = { ...bound, ...f } as Record<string, unknown>;
    const fields: Record<string, unknown> = {};
    for (const key of Object.keys(rest)) {
      fields[key] = redact(key) ? REDACTED : sanitizeValue(rest[key], redact);
    }
    const entry: LogEntry = {
      t: clock().toISOString(),
      level,
      scope,
      msg: scrubString(msg),
      fields: fields as Fields,
    };
    if (err !== undefined && err !== null) entry.err = serializeError(err);
    for (const sink of o.sinks) {
      try {
        sink.write(entry);
      } catch {
        // A broken sink must never break the app; the other sinks still get the entry.
        continue;
      }
    }
  };

  // Logging must never throw into the caller, whatever the fields contain.
  const emit = (level: Level, msg: string, f?: Record<string, unknown>): void => {
    try {
      emitUnsafe(level, msg, f);
    } catch {
      return;
    }
  };

  return {
    debug: (msg, f) => emit('debug', msg, f),
    info: (msg, f) => emit('info', msg, f),
    warn: (msg, f) => emit('warn', msg, f),
    error: (msg, f) => emit('error', msg, f),
    child: (b) => {
      const { scope: s, ...rest } = b;
      return build(o, typeof s === 'string' ? s : scope, { ...bound, ...rest });
    },
  };
}

export function createLogger(o: LoggerOptions): Logger {
  return build(o, o.scope, {});
}
