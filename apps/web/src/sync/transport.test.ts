import { SyncTransportError, classifyFailure } from '@kartei/sync-client';
import { describe, expect, it, vi } from 'vitest';
import { createFetchTransport } from './transport';

const DEVICE = '11111111-1111-4111-8111-111111111111';
const CTX = { accountId: 'user-a' };
const json = (status: number, body?: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

const pullBody = {
  instanceId: DEVICE,
  changes: [],
  logs: [],
  purged: [],
  cursor: 5,
  hasMore: false,
  serverTime: 1,
};

async function failure(p: Promise<unknown>): Promise<SyncTransportError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof SyncTransportError) return e;
    throw e;
  }
  throw new Error('expected a failure');
}

describe('fetch transport (ADR 0017 section 12)', () => {
  it('sends the protocol header, cookies and JSON for hello', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        json(200, {
          instanceId: DEVICE,
          serverTime: 1,
          status: 'ok',
          accountEmpty: false,
          maxSeq: 0,
        }),
      ),
    );
    const t = createFetchTransport(fetchFn);
    const res = await t.hello(
      { deviceId: DEVICE, instanceId: null, cursor: 0, lastPushSeq: 0 },
      CTX,
    );
    expect(res.status).toBe('ok');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/sync/hello');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toMatchObject({
      'X-Sync-Protocol': '1',
      'Content-Type': 'application/json',
      'X-Sync-Account': 'user-a',
    });
  });

  it('sends the account header on push and pull and hands the abort signal to fetch', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(json(200, { serverTime: 1, maxSeq: 0, rejected: [] })),
    );
    const ctl = new AbortController();
    const t = createFetchTransport(fetchFn);
    await t.push(
      { deviceId: DEVICE, instanceId: DEVICE, changes: [], logs: [] },
      {
        accountId: 'user-b',
        signal: ctl.signal,
      },
    );
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ 'X-Sync-Account': 'user-b' });
    expect(init.signal).toBe(ctl.signal);
    const pull = vi.fn(() => Promise.resolve(json(200, pullBody)));
    await createFetchTransport(pull).pull(0, 10, DEVICE, CTX);
    const [, pinit] = pull.mock.calls[0] as unknown as [string, RequestInit];
    expect(pinit.headers).toMatchObject({ 'X-Sync-Account': 'user-a' });
  });

  it('keeps the error code of a 409 accountMismatch', async () => {
    const t = createFetchTransport(() => Promise.resolve(json(409, { error: 'accountMismatch' })));
    const e = await failure(t.pull(0, 10, DEVICE, CTX));
    expect(e.status).toBe(409);
    expect(e.code).toBe('accountMismatch');
    expect(classifyFailure(e)).toBe('accountMismatch');
  });

  it('builds the pull query without a body or content type', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(json(200, pullBody)));
    await createFetchTransport(fetchFn).pull(7, 1000, DEVICE, CTX);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/sync/pull?cursor=7&limit=1000&deviceId=${DEVICE}`);
    expect(init.method).toBe('GET');
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it.each([426, 401, 409, 413, 429, 500])(
    'maps HTTP %i to a transport error with status',
    async (status) => {
      const t = createFetchTransport(() => Promise.resolve(json(status, { error: 'x' })));
      const e = await failure(t.pull(0, 10, DEVICE, CTX));
      expect(e.status).toBe(status);
    },
  );

  it('maps a network failure to an error without status', async () => {
    const t = createFetchTransport(() => Promise.reject(new TypeError('Failed to fetch')));
    const e = await failure(t.pull(0, 10, DEVICE, CTX));
    expect(e.status).toBeUndefined();
  });

  it('treats unreadable and malformed answers as retryable failures without status', async () => {
    const html = createFetchTransport(() =>
      Promise.resolve(new Response('<html>', { status: 200 })),
    );
    expect((await failure(html.pull(0, 10, DEVICE, CTX))).status).toBeUndefined();
    const wrong = createFetchTransport(() => Promise.resolve(json(200, { nope: true })));
    expect((await failure(wrong.pull(0, 10, DEVICE, CTX))).status).toBeUndefined();
  });

  it('lets pull items of unknown tables through for the quarantine (section 11)', async () => {
    const body = { ...pullBody, changes: [{ t: 'futureThing', id: DEVICE, fields: {} }] };
    const t = createFetchTransport(() => Promise.resolve(json(200, body)));
    expect((await t.pull(0, 10, DEVICE, CTX)).changes).toHaveLength(1);
  });

  it('never puts answer content into the error message', async () => {
    const t = createFetchTransport(() => Promise.resolve(json(500, { secret: 'Karteninhalt' })));
    expect((await failure(t.pull(0, 10, DEVICE, CTX))).message).not.toContain('Karteninhalt');
  });
});
