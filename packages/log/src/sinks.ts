import type { LogEntry, LogSink } from './types.js';

export function ringBufferSink(
  capacity: number,
): LogSink & { entries(): LogEntry[]; clear(): void } {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError('capacity must be a positive integer');
  }
  const buf: LogEntry[] = [];
  let next = 0;
  return {
    write(e) {
      if (buf.length < capacity) buf.push(e);
      else buf[next] = e;
      next = (next + 1) % capacity;
    },
    entries() {
      // Oldest first.
      return buf.length < capacity ? [...buf] : [...buf.slice(next), ...buf.slice(0, next)];
    },
    clear() {
      buf.length = 0;
      next = 0;
    },
  };
}

export function jsonLineSink(write: (line: string) => void): LogSink {
  return { write: (e) => write(JSON.stringify(e)) };
}

interface ConsoleLike {
  debug(...a: unknown[]): void;
  info(...a: unknown[]): void;
  warn(...a: unknown[]): void;
  error(...a: unknown[]): void;
}

export function consoleSink(): LogSink {
  const c = (globalThis as unknown as { console: ConsoleLike }).console;
  return {
    write(e) {
      c[e.level](`[${e.scope}] ${e.msg}`, e.fields, ...(e.err ? [e.err] : []));
    },
  };
}
