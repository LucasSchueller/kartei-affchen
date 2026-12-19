import { describe, expect, it } from 'vitest';
import { createMemoryTransport } from './testing.js';
import type { SyncTransport } from './transport.js';
import { World, makeDevice, newServer, seedDeck, flush, type Device } from './harness.test-util.js';

describe('account binding of requests (ADR 0017 section 10)', () => {
  it('sends the engine account with every request and syncs while the session matches', async () => {
    const world = new World();
    const server = newServer(world);
    const seen: string[] = [];
    const inner = createMemoryTransport(server);
    const transport: SyncTransport = {
      hello: (r, c) => (seen.push(c.accountId), inner.hello(r, c)),
      push: (r, c) => (seen.push(c.accountId), inner.push(r, c)),
      pull: (a, b, d, c) => (seen.push(c.accountId), inner.pull(a, b, d, c)),
    };
    const a = makeDevice(world, server, { accountId: 'u-1', engine: { transport } });
    await seedDeck(a, 1);
    expect((await a.engine.syncNow()).kind).toBe('ok');
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(new Set(seen)).toEqual(new Set(['u-1']));
  });

  it('stops without retry loop when the server reports accountMismatch', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, {
      accountId: 'u-1',
      transport: { sessionAccount: () => 'u-2' },
    });
    await seedDeck(a, 1);
    const outcome = await a.engine.syncNow();
    expect(outcome.kind).toBe('unauthorized');
    expect(a.engine.getStatus().status).toBe('unauthorized');
    expect(a.timers.size).toBe(0); // no backoff timer
    expect(a.calls.map((c) => c.method)).toEqual(['hello']); // nothing pushed or pulled
    a.engine.request('visible');
    a.engine.request('online');
    await flush();
    expect(a.calls.length).toBe(1);
  });

  it('stop() during a pull aborts before the next page', async () => {
    const world = new World();
    const server = newServer(world);
    const writer = makeDevice(world, server);
    for (let i = 0; i < 1200; i++)
      await writer.store.decks.create({ parentId: null, name: `d${i}` });
    expect((await writer.engine.syncNow()).kind).toBe('ok');

    const inner = createMemoryTransport(server);
    let pulls = 0;
    const ref: { reader?: Device } = {};
    const transport: SyncTransport = {
      hello: (r, c) => inner.hello(r, c),
      push: (r, c) => inner.push(r, c),
      pull: async (a, b, d, c) => {
        pulls += 1;
        const page = await inner.pull(a, b, d, c);
        if (pulls === 1) ref.reader?.engine.stop(); // the tab goes away while page 1 is in flight
        return page;
      },
    };
    const reader = makeDevice(world, server, { engine: { transport } });
    ref.reader = reader;
    const outcome = await reader.engine.syncNow();
    expect(outcome.kind).toBe('aborted');
    expect(pulls).toBe(1);
    // page 1 holds 1000 records: the writer's settings record (repaired before its full upload)
    // plus 999 decks
    expect((await reader.store.decks.list()).length).toBe(999);
    expect(reader.timers.size).toBe(0);
  });

  it('setAccount() to another user aborts the running cycle before its next request', async () => {
    const world = new World();
    const server = newServer(world);
    const inner = createMemoryTransport(server);
    const ref: { device?: Device } = {};
    const calls: string[] = [];
    const transport: SyncTransport = {
      hello: async (r, c) => {
        calls.push(`hello:${c.accountId}`);
        const res = await inner.hello(r, c);
        ref.device?.engine.setAccount('u-2');
        return res;
      },
      push: (r, c) => (calls.push(`push:${c.accountId}`), inner.push(r, c)),
      pull: (a, b, d, c) => (calls.push(`pull:${c.accountId}`), inner.pull(a, b, d, c)),
    };
    const device = makeDevice(world, server, { accountId: 'u-1', engine: { transport } });
    ref.device = device;
    await seedDeck(device, 1);
    const first = device.engine.syncNow();
    expect((await first).kind).toBe('aborted');
    await flush();
    // nothing of the first cycle went out under u-1 after the switch
    expect(calls.filter((c) => c.startsWith('push:u-1') || c.startsWith('pull:u-1'))).toEqual([]);
  });

  it('a cycle that was stopped does not schedule a retry', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const p = a.engine.syncNow();
    a.engine.stop();
    expect((await p).kind).toBe('aborted');
    expect(a.timers.size).toBe(0);
  });
});
