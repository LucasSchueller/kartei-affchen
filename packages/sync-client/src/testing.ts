import { SYNC_PROTOCOL_VERSION } from '@kartei/sync-protocol';
import { SyncServerError, type MemorySyncServer } from '@kartei/sync-protocol/testing';
import { SyncTransportError, type SyncTransport } from './transport.js';
import type { Timers } from './timers.js';

export interface MemoryTransportOptions {
  /** While true every call fails like a lost connection. */
  offline?: () => boolean;
  /** Protocol version the simulated client announces; default is the current one. */
  protocolVersion?: number;
  /** Called with the method name before each call (for counting). */
  onCall?: (method: 'hello' | 'push' | 'pull', itemCount: number) => void;
}

/** In-process transport over a {@link MemorySyncServer} with the real status codes. */
export function createMemoryTransport(
  server: MemorySyncServer,
  opts: MemoryTransportOptions = {},
): SyncTransport {
  const gate = (method: 'hello' | 'push' | 'pull', n: number): void => {
    opts.onCall?.(method, n);
    if (opts.offline?.()) throw new SyncTransportError('network down');
    const v = opts.protocolVersion ?? SYNC_PROTOCOL_VERSION;
    if (v < SYNC_PROTOCOL_VERSION - 1 || v > SYNC_PROTOCOL_VERSION)
      throw new SyncTransportError('upgrade required', 426);
  };
  return {
    hello: (r) => {
      gate('hello', 0);
      return Promise.resolve(server.hello(r));
    },
    push: (r) => {
      gate('push', r.changes.length + r.logs.length);
      try {
        return Promise.resolve(server.push(r));
      } catch (e) {
        if (e instanceof SyncServerError) throw new SyncTransportError(e.code, e.status);
        throw e;
      }
    },
    pull: (cursor, limit, deviceId) => {
      gate('pull', 0);
      return Promise.resolve(server.pull(cursor, limit, deviceId));
    },
  };
}

/** Manual timers: nothing runs until `advance`. */
export class ManualTimers implements Timers {
  now = 0;
  private nextId = 1;
  private readonly tasks = new Map<number, { at: number; fn: () => void; every?: number }>();

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.now + ms, fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.tasks.delete(h as number);
  }
  setInterval(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.now + ms, fn, every: ms });
    return id;
  }
  clearInterval(h: unknown): void {
    this.tasks.delete(h as number);
  }
  /** Number of scheduled timers. */
  get size(): number {
    return this.tasks.size;
  }
  /** Moves time forward, running due tasks in order; returns after each microtask flush. */
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void; every?: number }] | undefined;
      for (const e of this.tasks) if (e[1].at <= end && (!due || e[1].at < due[1].at)) due = e;
      if (!due) break;
      const [id, t] = due;
      this.now = t.at;
      if (t.every !== undefined) t.at += t.every;
      else this.tasks.delete(id);
      t.fn();
      await flush();
    }
    this.now = end;
  }
}

/** Lets pending promise chains settle. */
export async function flush(times = 500): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}
