// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createImportClient,
  ImportFailedError,
  type ImportWorkerLike,
  type WakeLockHandle,
} from './client';
import type { ImportRequest, ImportResponse, ImportRunReport } from './protocol';

// Plan M4 F11: the main-thread side of the worker protocol, against a fake worker.

class FakeWorker implements ImportWorkerLike {
  onmessage: ImportWorkerLike['onmessage'] = null;
  onerror: ImportWorkerLike['onerror'] = null;
  sent: ImportRequest[] = [];
  terminated = false;
  postMessage(m: ImportRequest): void {
    this.sent.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  say(m: ImportResponse): void {
    this.onmessage?.({ data: m } as MessageEvent<ImportResponse>);
  }
}

const REPORT: ImportRunReport = {
  at: '2030-03-01T08:00:00.000Z',
  format: 'anki',
  report: {
    notes: {
      created: 3,
      updated: 0,
      unchanged: 0,
      skippedDeleted: 0,
      skippedInvalid: 0,
      skippedDeckDeleted: 0,
      conflicts: 0,
    },
    cards: { created: 3, restored: 0, removed: 0 },
    logs: { added: 0, existing: 0, discarded: 0 },
    decks: { created: 1, updated: 0 },
    unsupported: {},
    updatedNotes: 0,
    aborted: false,
  },
};
const OPTIONS = { underParentDeck: false, keepLocalChanges: true };
const FILE = new File(['x'], 'a.colpkg');

function setup(extra: { lock?: WakeLockHandle | null; cancelGraceMs?: number } = {}) {
  const worker = new FakeWorker();
  const client = createImportClient({
    createWorker: () => worker,
    requestWakeLock: () => Promise.resolve(extra.lock ?? null),
    ...(extra.cancelGraceMs === undefined ? {} : { cancelGraceMs: extra.cancelGraceMs }),
  });
  return { worker, client };
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

describe('import client', () => {
  it('sends the file with its name and options, reports progress, resolves with the report and ends the worker', async () => {
    const { worker, client } = setup();
    const progress: string[] = [];
    let written = 0;
    const done = client.run(FILE, OPTIONS, {
      onProgress: (p) => progress.push(`${p.phase}:${String(p.done)}/${String(p.total)}`),
      onWritten: () => (written += 1),
    });
    await tick();
    expect(worker.sent).toEqual([
      { type: 'import', file: FILE, name: 'a.colpkg', options: OPTIONS },
    ]);
    worker.say({ type: 'progress', progress: { phase: 'read', done: 1, total: 1 } });
    worker.say({ type: 'progress', progress: { phase: 'notes', done: 100, total: 250 } });
    worker.say({ type: 'progress', progress: { phase: 'notes', done: 200, total: 250 } });
    worker.say({ type: 'report', report: REPORT });
    await expect(done).resolves.toEqual(REPORT);
    expect(progress).toEqual(['read:1/1', 'notes:100/250', 'notes:200/250']);
    // after each block and once more at the end: the refresh hook for plan M4 R4
    expect(written).toBe(3);
    expect(worker.terminated).toBe(true);
  });

  it('turns an error code of the worker into a typed error and ends the worker', async () => {
    const { worker, client } = setup();
    const done = client.run(FILE, OPTIONS);
    await tick();
    worker.say({ type: 'error', code: 'not_enough_space' });
    await expect(done).rejects.toMatchObject({
      name: 'ImportFailedError',
      code: 'not_enough_space',
    });
    await expect(done).rejects.toBeInstanceOf(ImportFailedError);
    expect(worker.terminated).toBe(true);
  });

  it('treats a crash of the worker as "unknown"', async () => {
    const { worker, client } = setup();
    const done = client.analyse(FILE);
    await tick();
    worker.onerror?.(new Event('error'));
    await expect(done).rejects.toMatchObject({ code: 'unknown' });
    expect(worker.terminated).toBe(true);
  });

  it('analysis resolves with the numbers, writes nothing and aborting terminates at once', async () => {
    const { worker, client } = setup();
    const ok = client.analyse(FILE);
    await tick();
    expect(worker.sent[0]).toMatchObject({ type: 'analyse', name: 'a.colpkg' });
    const analysis = {
      format: 'anki' as const,
      counts: { notes: 1, cards: 1, logs: 0, media: 0, decks: 1 },
      hints: [],
      space: { neededBytes: 1, availableBytes: null },
    };
    worker.say({ type: 'analysis', analysis });
    await expect(ok).resolves.toEqual(analysis);

    const second = setup();
    const abort = new AbortController();
    const cancelled = second.client.analyse(FILE, { signal: abort.signal });
    await tick();
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    expect(second.worker.terminated).toBe(true);
  });

  it('cancel asks the worker to stop after its block and resolves with its aborted report', async () => {
    const { worker, client } = setup();
    const abort = new AbortController();
    const done = client.run(FILE, OPTIONS, { signal: abort.signal });
    await tick();
    abort.abort();
    expect(worker.sent.at(-1)).toEqual({ type: 'cancel' });
    expect(worker.terminated).toBe(false);
    const aborted = { ...REPORT, report: { ...REPORT.report, aborted: true } };
    worker.say({ type: 'report', report: aborted });
    await expect(done).resolves.toEqual(aborted);
    expect(worker.terminated).toBe(true);
  });

  it('terminates a worker that does not answer a cancel within the grace period', async () => {
    const { worker, client } = setup({ cancelGraceMs: 50 });
    const abort = new AbortController();
    const done = client.run(FILE, OPTIONS, { signal: abort.signal });
    await tick();
    vi.useFakeTimers();
    abort.abort();
    const settled = expect(done).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(60);
    await settled;
    expect(worker.terminated).toBe(true);
  });

  it('does not start a worker run for a signal that is aborted already', async () => {
    const { worker, client } = setup();
    const abort = new AbortController();
    abort.abort();
    await expect(client.run(FILE, OPTIONS, { signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(worker.sent).toEqual([]);
    expect(worker.terminated).toBe(true);
  });

  it('holds the wake lock for the run and releases it afterwards, also after an error', async () => {
    const release = vi.fn(() => Promise.resolve());
    const { worker, client } = setup({ lock: { release } });
    const done = client.run(FILE, OPTIONS);
    await tick();
    expect(release).not.toHaveBeenCalled();
    worker.say({ type: 'error', code: 'unknown' });
    await expect(done).rejects.toBeInstanceOf(ImportFailedError);
    expect(release).toHaveBeenCalledTimes(1);
  });
});
