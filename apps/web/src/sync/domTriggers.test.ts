import { createSyncTriggers, type SyncReason } from '@kartei/sync-client';
import { describe, expect, it } from 'vitest';
import { beginStudy } from '../offline/studyGate';
import { browserTriggerEnv } from './browserEnv';
import { attachSyncTriggers } from './domTriggers';

describe('sync triggers (ADR 0017 section 12)', () => {
  function setup() {
    const reasons: SyncReason[] = [];
    const intervals: (() => void)[] = [];
    const triggers = createSyncTriggers({
      request: (r) => reasons.push(r),
      timers: {
        setTimeout: () => 0,
        clearTimeout: () => undefined,
        setInterval: (fn) => {
          intervals.push(fn);
          return intervals.length;
        },
        clearInterval: () => undefined,
      },
    });
    return { reasons, intervals, triggers };
  }

  it('requests on start, interval, online, visible and after a session; stops on detach', () => {
    const { reasons, intervals, triggers } = setup();
    const detach = attachSyncTriggers(triggers, browserTriggerEnv);
    expect(reasons).toEqual(['start']);

    intervals[0]?.();
    window.dispatchEvent(new Event('online'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    beginStudy()();
    expect(reasons).toEqual(['start', 'interval', 'online', 'visible', 'session']);

    detach();
    window.dispatchEvent(new Event('online'));
    beginStudy()();
    expect(reasons).toHaveLength(5);
  });

  it('ignores visibilitychange to hidden and only the end of the last session counts', () => {
    const { reasons, triggers } = setup();
    const detach = attachSyncTriggers(triggers, browserTriggerEnv);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const a = beginStudy();
    const b = beginStudy();
    a();
    expect(reasons).toEqual(['start']);
    b();
    expect(reasons).toEqual(['start', 'session']);
    detach();
  });
});
