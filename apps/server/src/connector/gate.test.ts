import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGate } from './gate.js';

/** Jobs that end when told to; counts how many run at once. */
function jobs() {
  const ends: (() => void)[] = [];
  let active = 0;
  return {
    job: async () => {
      active += 1;
      await new Promise<void>((resolve) => ends.push(resolve));
      active -= 1;
      return 'done';
    },
    active: () => active,
    endAll: async () => {
      while (ends.length > 0) {
        ends.shift()!();
        await vi.advanceTimersByTimeAsync(0);
      }
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('gate', () => {
  it('runs one job per key and a few overall, then the waiting ones', async () => {
    vi.useFakeTimers();
    const gate = createGate({ total: 2, waitingPerKey: 5, waitMs: 1000 });
    const j = jobs();
    const all = ['a', 'a', 'b', 'c'].map((k) => gate.run(k, j.job));
    await vi.advanceTimersByTimeAsync(0);
    expect(j.active()).toBe(2); // a and b
    await j.endAll();
    expect(await Promise.all(all)).toEqual(['done', 'done', 'done', 'done']);
  });

  it('turns callers away when too many wait or it takes too long', async () => {
    vi.useFakeTimers();
    const gate = createGate({ total: 2, waitingPerKey: 1, waitMs: 1000 });
    const j = jobs();
    const first = gate.run('a', j.job);
    const second = gate.run('a', j.job);
    expect(await gate.run('a', j.job)).toBeNull();
    await vi.advanceTimersByTimeAsync(1001);
    expect(await second).toBeNull();
    await j.endAll();
    expect(await first).toBe('done');
    expect(j.active()).toBe(0);
  });

  it('frees the slot of a failed job', async () => {
    const gate = createGate({ total: 1, waitingPerKey: 1, waitMs: 1000 });
    await expect(gate.run('a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await gate.run('a', () => Promise.resolve(1))).toBe(1);
  });
});
