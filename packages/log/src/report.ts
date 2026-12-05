import { DEFAULT_REDACT, sanitizeStack, sanitizeValue, serializeError } from './sanitize.js';
import type { Fields, LogEntry, SerializedError } from './types.js';

export interface ReportEnv {
  appVersion: string;
  buildTime: string;
  userAgent: string;
  language: string;
  screen: string;
  storage: { usage: number; quota: number } | null;
  dbVersion: number | null;
}

export interface ErrorReport {
  format: 'kartei-fehlerbericht';
  version: 1;
  createdAt: string;
  env: ReportEnv;
  error: SerializedError | null;
  log: LogEntry[];
}

/**
 * Builds a JSON-serializable report. Entries are sanitized again (they may come from a
 * persisted mirror written by an older build), so no redacted value or URL credential survives.
 */
export function buildErrorReport(i: {
  error?: unknown;
  entries: readonly LogEntry[];
  env: ReportEnv;
  clock?: () => Date;
  /** Same predicate as the logger's; defaults to `DEFAULT_REDACT`. */
  redact?: (key: string) => boolean;
}): ErrorReport {
  const clean = <T>(v: T): T => sanitizeValue(v, i.redact ?? DEFAULT_REDACT) as T;
  const log = i.entries.map((e): LogEntry => {
    const out: LogEntry = {
      t: e.t,
      level: e.level,
      scope: clean(e.scope),
      msg: clean(e.msg),
      fields: clean<Fields>(e.fields),
    };
    if (e.err) {
      const err = clean(e.err);
      if (typeof err.stack === 'string') {
        const stack = sanitizeStack(err.stack);
        if (stack) err.stack = stack;
        else delete err.stack;
      }
      out.err = err;
    }
    return out;
  });
  return {
    format: 'kartei-fehlerbericht',
    version: 1,
    createdAt: (i.clock ?? (() => new Date()))().toISOString(),
    env: clean(i.env),
    error: i.error === undefined || i.error === null ? null : serializeError(i.error),
    log,
  };
}
