import { consoleSink, createLogger, ringBufferSink, type LogSink } from '@kartei/log';
import { createLogMirror } from './idbLog';

/** In-memory ring buffer of the current session (ADR 0009: 200 entries). */
export const ring = ringBufferSink(200);
/** Mirror in the Dexie table `logs`; attached once the local database is open. */
export const mirror = createLogMirror();

const sinks: LogSink[] = [ring, mirror];
if (import.meta.env.DEV) sinks.push(consoleSink());

/** App-wide logger. Messages are fixed texts, values go into fields (never card content). */
export const logger = createLogger({
  scope: 'web',
  level: import.meta.env.DEV ? 'debug' : 'info',
  sinks,
});

/** Starts mirroring after the database exists; entries logged before are flushed first. */
export function attachLogMirror(): Promise<void> {
  return mirror.attach(ring.entries());
}
