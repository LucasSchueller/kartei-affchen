import { buildErrorReport, type ErrorReport, type LogEntry, type ReportEnv } from '@kartei/log';
import { getLastError } from './lastError';
import { mirror, ring } from './logger';

const entryKey = (e: LogEntry): string =>
  `${e.t}|${e.scope}|${e.level}|${e.msg}|${JSON.stringify(e.fields)}`;

/** Entries of this session plus the persisted mirror (history before a reload), deduplicated. */
export async function collectEntries(): Promise<LogEntry[]> {
  let stored: LogEntry[] = [];
  try {
    stored = await mirror.readAll();
  } catch {
    // the in-memory entries still make a useful report
    stored = [];
  }
  const seen = new Set<string>();
  const all: LogEntry[] = [];
  for (const e of [...stored, ...ring.entries()]) {
    const key = entryKey(e);
    if (!seen.has(key)) {
      seen.add(key);
      all.push(e);
    }
  }
  return all.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

async function storageEstimate(): Promise<ReportEnv['storage']> {
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}

/** Builds the report locally; nothing is sent anywhere (ADR 0009 section 5). */
export async function createReport(error: unknown = getLastError()): Promise<ErrorReport> {
  return buildErrorReport({
    error,
    entries: await collectEntries(),
    env: {
      appVersion: __APP_VERSION__,
      buildTime: __BUILD_TIME__,
      userAgent: navigator.userAgent,
      language: navigator.language,
      screen: `${String(screen.width)}x${String(screen.height)}`,
      storage: await storageEstimate(),
      dbVersion: mirror.dbVersion(),
    },
  });
}

export function reportFileName(now: Date = new Date()): string {
  return `fehlerbericht-${now.toISOString().slice(0, 10)}.json`;
}
