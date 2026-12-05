import type { SerializedError } from './types.js';

export const REDACTED = '[redacted]';
export const MAX_MESSAGE_LENGTH = 300;
const MAX_DEPTH = 6;
const MAX_CAUSE_DEPTH = 4;

/** Keys whose values may carry learning content or personal data (ADR 0009 section 4). */
const BLOCKED_KEY =
  /text|front|back|content|note|answer|email|password|token|secret|cookie|authorization|url|query/i;

export const DEFAULT_REDACT = (key: string): boolean => BLOCKED_KEY.test(key);

const CREDENTIALS_IN_URL = /([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*@/gi;

/** Strips `user:password@` from any URL inside a string. */
export function scrubString(s: string): string {
  return s.replace(CREDENTIALS_IN_URL, `$1${REDACTED}@`);
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export function serializeError(e: unknown): SerializedError {
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    const out: SerializedError = {
      name: scrubString(e.name),
      message: truncate(scrubString(e.message), MAX_MESSAGE_LENGTH),
    };
    if (typeof code === 'string') out.code = truncate(scrubString(code), 60);
    if (typeof e.stack === 'string') out.stack = scrubString(e.stack);
    return out;
  }
  // Non-Error throwables (strings, objects) may hold content: keep only their type.
  return { name: 'NonError', message: `Non-Error value thrown (${typeof e})` };
}

function sanitizeError(
  e: Error,
  redact: (key: string) => boolean,
  depth: number,
  causeDepth: number,
  path: WeakSet<object>,
): unknown {
  const s = serializeError(e);
  const out: Record<string, unknown> = { name: s.name, message: s.message };
  if (s.code !== undefined) out.code = s.code;
  if (e.cause !== undefined && causeDepth < MAX_CAUSE_DEPTH) {
    out.cause =
      e.cause instanceof Error
        ? sanitizeError(e.cause, redact, depth + 1, causeDepth + 1, path)
        : sanitizeValue(e.cause, redact, depth + 1, path);
  }
  return out;
}

/** Converts any value to a JSON-safe one: redacts keys, scrubs URL credentials, breaks cycles. */
export function sanitizeValue(
  v: unknown,
  redact: (key: string) => boolean,
  depth = 0,
  path: WeakSet<object> = new WeakSet(),
): unknown {
  if (v === null) return null;
  switch (typeof v) {
    case 'string':
      return scrubString(v);
    case 'number':
      return Number.isFinite(v) ? v : null;
    case 'boolean':
      return v;
    case 'bigint':
      return v.toString();
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined;
    default:
      break;
  }
  const obj = v;
  if (path.has(obj)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[truncated]';
  path.add(obj);
  try {
    if (obj instanceof Error) return sanitizeError(obj, redact, depth, 0, path);
    if (Array.isArray(obj)) {
      return obj.map((x) => sanitizeValue(x, redact, depth + 1, path) ?? null);
    }
    if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? null : obj.toISOString();
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) {
      if (redact(key)) {
        out[key] = REDACTED;
        continue;
      }
      const s = sanitizeValue((obj as Record<string, unknown>)[key], redact, depth + 1, path);
      if (s !== undefined) out[key] = s;
    }
    return out;
  } finally {
    path.delete(obj);
  }
}
