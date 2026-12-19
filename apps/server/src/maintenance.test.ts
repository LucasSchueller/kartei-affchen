import { createLogger } from '@kartei/log';
import { describe, expect, it, vi } from 'vitest';
import { startMaintenance } from './maintenance.js';

// ADR 0018 section 5: extra jobs (expiry of stale uploads) hang on the hourly maintenance.
describe('startMaintenance jobs', () => {
  const log = createLogger({ scope: 'test', level: 'error', sinks: [] });
  const auth = { maintenance: () => Promise.resolve({ skipped: true } as never) };

  it('runs every job after the auth maintenance, even when one of them fails', async () => {
    const ran: string[] = [];
    const m = startMaintenance(auth, log, {
      jobs: [
        () => Promise.reject(new Error('boom')),
        () => {
          ran.push('second');
          return Promise.resolve();
        },
      ],
    });
    await vi.waitFor(() => expect(ran).toEqual(['second']));
    m.stop();
  });
});
