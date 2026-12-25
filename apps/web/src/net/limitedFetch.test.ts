import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { limitedFetch } from './limitedFetch';

/** Never answers; rejects only when aborted, like a hanging connection. */
const hanging = vi.fn(
  (_i: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_res, reject) => {
      if (init?.signal?.aborted) reject(new TypeError('aborted'));
      init?.signal?.addEventListener('abort', () => reject(new TypeError('aborted')));
    }),
);

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

describe('limitedFetch', () => {
  it('rejects a request that never gets an answer', async () => {
    const p = limitedFetch({ headersMs: 100, totalMs: 1000 }, hanging)('/x').catch(() => 'gave up');
    await vi.advanceTimersByTimeAsync(110);
    expect(await p).toBe('gave up');
  });

  it('cuts off a body that never ends, but not at the header limit', async () => {
    let signal: AbortSignal | null | undefined;
    const answers = (_i: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal;
      return Promise.resolve(new Response('x'));
    };
    await limitedFetch({ headersMs: 100, totalMs: 1000 }, answers)('/x');
    await vi.advanceTimersByTimeAsync(900);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(signal?.aborted).toBe(true);
  });

  it('lets a slow body through and cuts off one that stands still', async () => {
    let signal: AbortSignal | null | undefined;
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const answers = (_i: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal;
      const stream = new ReadableStream<Uint8Array>({ start: (c) => void (body = c) });
      return Promise.resolve(new Response(stream, { headers: { 'content-type': 'image/png' } }));
    };
    const res = await limitedFetch({ idleMs: 100 }, answers)('/x');
    expect(res.headers.get('content-type')).toBe('image/png');
    const text = res.text();
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(80);
      body.enqueue(new Uint8Array([65]));
    }
    await vi.advanceTimersByTimeAsync(10);
    expect(signal?.aborted).toBe(false);
    body.close();
    expect(await text).toBe('AAAAA');

    const stuck = await limitedFetch({ idleMs: 100 }, answers)('/x');
    void stuck.text().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(110);
    expect(signal?.aborted).toBe(true);
  });

  it('still follows the signal of the caller', async () => {
    const ctl = new AbortController();
    const p = limitedFetch({ totalMs: 1000 }, hanging)('/x', { signal: ctl.signal }).catch(
      () => 'aborted',
    );
    ctl.abort();
    expect(await p).toBe('aborted');
  });
});
