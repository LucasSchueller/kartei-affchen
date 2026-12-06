import type { AuthService } from '@kartei/auth';
import type { Logger } from '@kartei/log';

const HOUR_MS = 3_600_000;

/**
 * Runs `auth.maintenance()` right away and then every `intervalMs` (default one hour).
 * Runs never overlap and a failure only logs; `stop()` cancels the timer at shutdown.
 */
export function startMaintenance(
  auth: Pick<AuthService, 'maintenance'>,
  log: Logger,
  o: { intervalMs?: number } = {},
): { stop(): void } {
  let running = false;
  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const report = await auth.maintenance();
      if (!report.skipped) log.info('maintenance.done', { ...report });
    } catch {
      // The service already logged the failure type; the next run tries again.
      log.warn('maintenance.failed');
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
