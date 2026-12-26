import type { SerializedError } from './types.js';

export const REDACTED = '[redacted]';
export const UNSERIALIZABLE = '[unserializable]';
export const MAX_MESSAGE_LENGTH = 300;
export const MAX_STRING_LENGTH = 1000;
export const MAX_STACK_LENGTH = 2000;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 50;
const MAX_DEPTH = 6;
const MAX_CAUSE_DEPTH = 4;

/** Key segments (camelCase / snake_case words) that name learning content or personal data. */
const BLOCKED_WORDS = new Set([
  'text',
  'front',
  'back',
  'content',
  'note',
  'notes',
  'answer',
  'answers',
  'email',
  'password',
  'token',
  'secret',
  'url',
  'urls',
  'query',
  'sid',
]);
/** Secrets are matched anywhere in the key (separators removed, lower case). */
const BLOCKED_PARTS = [
  'apikey',
  'bearer',
  'credential',
  'passwd',
  'password',
  'sessionkey',
  'cookie',
  'authorization',
  'secret',
  'token',
];

/** Matches content when the key's last word names it (`answer`, `cardAnswer`, `front_text`, not `answerCount`), parts for secrets. */
export const DEFAULT_REDACT = (key: string): boolean => {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map((w) => w.toLowerCase());
  const last = words.filter((w) => w !== '').pop();
  if (last !== undefined && BLOCKED_WORDS.has(last)) return true;
  const flat = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return BLOCKED_PARTS.some((p) => flat.includes(p));
};

// Everything up to the last '@' before the first '/', '?', '#' or whitespace is credentials.
const CREDENTIALS_IN_URL = /([a-z][a-z0-9+.-]*:\/\/)[^\s/?#]*@/gi;
const SENSITIVE_PARAM =
  /([?&;])([^=&#\s]*(?:token|key|secret|passw|code|sig|auth|session)[^=&#\s]*)=[^&#\s]*/gi;

/** Strips URL credentials and values of sensitive query parameters from a string. */
export function scrubString(s: string): string {
  return s
    .replace(CREDENTIALS_IN_URL, `$1${REDACTED}@`)
    .replace(SENSITIVE_PARAM, `$1$2=${REDACTED}`);
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

const V8_FRAME = /^\s*at\s/;
/** Safari and Firefox write `name@url:line:column`, without a header line. */
const URL_FRAME = /^[\w$.<>/*[\] ]{0,120}@(?:https?|blob|file):[^\s@]+:\d+:\d+$/;

/** Keeps only the frames: the header line repeats the (possibly content-bearing) message. */
export function sanitizeStack(stack: string): string {
  const frames = stack
    .split('\n')
    .filter((l) => V8_FRAME.test(l) || URL_FRAME.test(l))
    .join('\n');
  return truncate(scrubString(frames), MAX_STACK_LENGTH);
}

export function serializeError(e: unknown): SerializedError {
  try {
    if (e instanceof Error) {
      const code = (e as { code?: unknown }).code;
      const out: SerializedError = {
        name: truncate(scrubString(String(e.name)), 100),
        message: truncate(scrubString(String(e.message)), MAX_MESSAGE_LENGTH),
      };
      if (typeof code === 'string') out.code = truncate(scrubString(code), 60);
      if (typeof e.stack === 'string') {
        const stack = sanitizeStack(e.stack);
        if (stack) out.stack = stack;
      }
      return out;
    }
    // Non-Error throwables (strings, objects) may hold content: keep only their type.
    return { name: 'NonError', message: `Non-Error value thrown (${typeof e})` };
  } catch {
    return { name: 'Error', message: UNSERIALIZABLE };
  }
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
  if (s.stack !== undefined) out.stack = s.stack;
  if (e.cause !== undefined && causeDepth < MAX_CAUSE_DEPTH) {
    out.cause =
      e.cause instanceof Error
        ? sanitizeError(e.cause, redact, depth + 1, causeDepth + 1, path)
        : sanitizeValue(e.cause, redact, depth + 1, path);
  }
  return out;
}

/**
 * Converts any value to a JSON-safe one: redacts keys, scrubs URLs, breaks cycles, bounds size.
 * Never throws; hostile getters or proxies yield `[unserializable]`.
 */
export function sanitizeValue(
  v: unknown,
  redact: (key: string) => boolean,
  depth = 0,
  path: WeakSet<object> = new WeakSet(),
): unknown {
  if (v === null) return null;
  switch (typeof v) {
    case 'string':
      return truncate(scrubString(truncate(v, MAX_STRING_LENGTH * 4)), MAX_STRING_LENGTH);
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
      const items = obj
        .slice(0, MAX_ARRAY_ITEMS)
        .map((x) => sanitizeValue(x, redact, depth + 1, path) ?? null);
      if (obj.length > MAX_ARRAY_ITEMS) items.push(`[+${obj.length - MAX_ARRAY_ITEMS} more]`);
      return items;
    }
    if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? null : obj.toISOString();
    const out: Record<string, unknown> = {};
    const keys = Object.keys(obj);
    for (const key of keys.slice(0, MAX_OBJECT_KEYS)) {
      if (redact(key)) {
        out[key] = REDACTED;
        continue;
      }
      const s = sanitizeValue((obj as Record<string, unknown>)[key], redact, depth + 1, path);
      if (s !== undefined) out[key] = s;
    }
    if (keys.length > MAX_OBJECT_KEYS) out['[more]'] = keys.length - MAX_OBJECT_KEYS;
    return out;
  } catch {
    return UNSERIALIZABLE;
  } finally {
    path.delete(obj);
  }
}
