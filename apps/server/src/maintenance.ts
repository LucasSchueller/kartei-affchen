import type { AuthService } from '@kartei/auth';
import type { Logger } from '@kartei/log';
import { errorFields } from './errors.js';

const HOUR_MS = 3_600_000;

/**
 * Runs `auth.maintenance()` right away and then every `intervalMs` (default one hour).
 * Runs never overlap and a failure only logs; `stop()` cancels the timer at shutdown.
 */
export function startMaintenance(
  auth: Pick<AuthService, 'maintenance'>,
  log: Logger,
  o: {
    intervalMs?: number;
    /** Further jobs of the same run, e.g. the sync tombstone purge. A failure only logs. */
    tasks?: ReadonlyArray<{ name: string; run: () => Promise<unknown> }>;
  } = {},
): { stop(): void } {
  let running = false;
  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      try {
        const report = await auth.maintenance();
        if (!report.skipped) log.info('maintenance.done', { ...report });
      } catch {
        // The service already logged the failure type; the next run tries again.
        log.warn('maintenance.failed');
      }
      for (const task of o.tasks ?? []) {
        try {
          const n = await task.run();
          if (typeof n === 'number' && n > 0) log.info('maintenance.task', { task: task.name, n });
        } catch (err) {
          log.warn('maintenance.task_failed', { task: task.name, ...errorFields(err) });
        }
      }
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), o.intervalMs ?? HOUR_MS);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
    },
  };
}
