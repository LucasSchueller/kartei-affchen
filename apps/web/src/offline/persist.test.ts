import { describe, expect, it, vi } from 'vitest';
import { readPersistStatus, requestPersist, requestPersistenceOnce } from './persist';

const log = () => ({ warn: vi.fn(), info: vi.fn() });

describe('storage persistence', () => {
  it('reports unsupported browsers', async () => {
    expect(await readPersistStatus(undefined, log())).toBe('unsupported');
    expect(await requestPersist(undefined, log())).toBe('unsupported');
  });

  it('does not ask again when already persisted', async () => {
    const persist = vi.fn();
    const status = await requestPersist({ persisted: () => Promise.resolve(true), persist }, log());
    expect(status).toBe('persisted');
    expect(persist).not.toHaveBeenCalled();
  });

  it('maps grant and refusal', async () => {
    const make = (granted: boolean) => ({
      persisted: () => Promise.resolve(false),
      persist: () => Promise.resolve(granted),
    });
    const l = log();
    expect(await requestPersist(make(true), l)).toBe('persisted');
    expect(await requestPersist(make(false), l)).toBe('denied');
    expect(l.info).toHaveBeenCalledWith('persistent storage requested', { granted: false });
  });

  it('logs and never throws when the API fails', async () => {
    const boom = new Error('nope');
    const l = log();
    const failing = {
      persisted: () => Promise.reject(boom),
      persist: () => Promise.reject(boom),
    };
    expect(await requestPersist(failing, l)).toBe('unknown');
    expect(await readPersistStatus(failing, l)).toBe('unknown');
    expect(l.warn).toHaveBeenCalledTimes(2);
  });

  it('asks automatically only once per device', async () => {
    const store = new Map<string, string>();
    const memory = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const ask = vi.fn(() => Promise.resolve('denied' as const));
    expect(await requestPersistenceOnce(memory, ask)).toBe('denied');
    expect(await requestPersistenceOnce(memory, ask)).toBe('skipped');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('still asks when the memory is unavailable', async () => {
    const ask = vi.fn(() => Promise.resolve('persisted' as const));
    expect(await requestPersistenceOnce(undefined, ask)).toBe('persisted');
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
