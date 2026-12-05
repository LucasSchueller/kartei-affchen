import { statfs } from 'node:fs/promises';

export type CheckDatabase = () => Promise<{ ok: boolean }>;

export const DATABASE_TIMEOUT_MS = 2000;

export interface HealthReport {
  status: 'ok' | 'error';
  database: 'ok' | 'error';
  diskFreeBytes: number | null;
  version: string;
}

async function databaseOk(check: CheckDatabase, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    const result = await Promise.race([check(), timeout]);
    return result.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function freeBytes(dir: string): Promise<number | null> {
  try {
    const s = await statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

export async function buildHealthReport(opts: {
  checkDatabase: CheckDatabase;
  mediaDir: string;
  version: string;
  databaseTimeoutMs?: number;
}): Promise<HealthReport> {
  const [dbOk, diskFreeBytes] = await Promise.all([
    databaseOk(opts.checkDatabase, opts.databaseTimeoutMs ?? DATABASE_TIMEOUT_MS),
    freeBytes(opts.mediaDir),
  ]);
  return {
    status: dbOk ? 'ok' : 'error',
    database: dbOk ? 'ok' : 'error',
    diskFreeBytes,
    version: opts.version,
  };
}
