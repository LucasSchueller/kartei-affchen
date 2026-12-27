import { describe, expect, it, vi } from 'vitest';
import { shareOrDownload } from '../data/backup';
import { planReminders, readReminder, REMINDER_DAYS, type ReminderDeps } from './reminder';
import { createAppFetch } from './serverFetch';
import { createAppSession, type TokenVault } from './session';
import { appShareEnv, type NativeFiles } from './shareEnv';

const vault = () => {
  const stored: (string | null)[] = [];
  const v: TokenVault = {
    read: () => Promise.resolve(null),
    write: (t) => {
      stored.push(t);
      return Promise.resolve();
    },
  };
  return { v, stored };
};
const answer = (session?: string) =>
  new Response('{}', { headers: session === undefined ? {} : { 'X-Kartei-Session': session } });

describe('session of the packaged app', () => {
  it('keeps the token of the sign-in, sends it from then on and drops it on sign-out', async () => {
    const { v, stored } = vault();
    const session = createAppSession(null, v);
    const inner = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
    inner.mockResolvedValueOnce(answer('t1')).mockResolvedValueOnce(answer());
    inner.mockResolvedValueOnce(answer('none'));
    const f = createAppFetch('https://k.example', session, inner);

    await f('/api/auth/sign-in', { method: 'POST', credentials: 'same-origin' });
    await f('/api/sync/pull', { headers: { 'X-Sync-Account': 'a' } });
    const [url, init] = inner.mock.calls[1] ?? [];
    const headers = new Headers(init?.headers);
    expect(url).toBe('https://k.example/api/sync/pull');
    expect(headers.get('authorization')).toBe('Bearer t1');
    expect(headers.get('x-sync-account')).toBe('a');
    expect(init?.credentials).toBe('omit');

    await f('/api/auth/sign-out', { method: 'POST' });
    expect(session.current()).toBeNull();
    await vi.waitFor(() => expect(stored).toEqual(['t1', null]));
  });

  it('a late answer to the old session neither revives it nor ends the new one', () => {
    const session = createAppSession('new', vault().v);
    session.replace('old', 'old-renewed');
    session.replace('old', null);
    expect(session.current()).toBe('new');
  });

  it('never sends the token to another address', async () => {
    const inner = vi.fn<() => Promise<Response>>();
    const f = createAppFetch('https://k.example', createAppSession('t', vault().v), inner);
    await expect(f('https://evil.example/')).rejects.toThrow();
    await expect(f('//evil.example/')).rejects.toThrow();
    expect(inner).not.toHaveBeenCalled();
  });
});

describe('daily reminder', () => {
  const now = new Date(2026, 11, 27, 12, 0);
  const deps = (o: { granted?: boolean; studied?: boolean } = {}) => {
    const planned: Date[][] = [];
    const d: ReminderDeps = {
      now: () => now,
      permission: () => Promise.resolve(o.granted ?? true),
      studiedToday: () => Promise.resolve(o.studied ?? false),
      plan: (at) => {
        planned.push(at);
        return Promise.resolve();
      },
    };
    return { d, planned };
  };
  const on = { enabled: true, time: '18:30' };

  it('reminds from today on, and from tomorrow on once cards were studied or the time passed', async () => {
    const open = deps();
    await planReminders(on, open.d);
    expect(open.planned[0]).toHaveLength(REMINDER_DAYS);
    expect(open.planned[0]?.[0]).toEqual(new Date(2026, 11, 27, 18, 30));

    const studied = deps({ studied: true });
    await planReminders(on, studied.d);
    expect(studied.planned[0]?.[0]).toEqual(new Date(2026, 11, 28, 18, 30));

    const passed = deps();
    await planReminders({ enabled: true, time: '08:00' }, passed.d);
    expect(passed.planned[0]?.[0]).toEqual(new Date(2026, 11, 28, 8, 0));
  });

  it('switching off removes the plan; without permission nothing is planned', async () => {
    const off = deps();
    expect(await planReminders({ ...on, enabled: false }, off.d)).toBe('off');
    expect(off.planned).toEqual([[]]);
    const denied = deps({ granted: false });
    expect(await planReminders(on, denied.d, true)).toBe('denied');
    expect(denied.planned).toEqual([]);
  });

  it('a damaged setting counts as off', () => {
    expect(readReminder({ getItem: () => '{"enabled":true,"time":"99:99"}' }).enabled).toBe(false);
    expect(readReminder({ getItem: () => 'nonsense' }).enabled).toBe(false);
  });
});

describe('files leaving the packaged app', () => {
  const files = (o: { saved?: boolean; fail?: boolean } = {}) => {
    const pieces: string[] = [];
    const removed: string[] = [];
    const n: NativeFiles = {
      write: (_name, base64) => {
        pieces.push(base64);
        return Promise.resolve();
      },
      uri: (name) => Promise.resolve(`file:///cache/${name}`),
      save: () => (o.fail ? Promise.reject(new Error('full')) : Promise.resolve(o.saved ?? true)),
      remove: (name) => {
        removed.push(name);
        return Promise.resolve();
      },
    };
    return { n, pieces, removed };
  };

  it('writes a large backup in pieces that join to the same bytes and cleans up', async () => {
    const bytes = new Uint8Array(2_000_000).map((_, i) => (i * 31) % 251);
    const f = files();
    expect(await shareOrDownload(new Blob([bytes]), 'a.lernpaket', appShareEnv(f.n))).toBe(
      'shared',
    );
    expect(f.pieces.length).toBeGreaterThan(1);
    expect(Buffer.from(f.pieces.join(''), 'base64').equals(Buffer.from(bytes))).toBe(true);
    expect(f.removed).toEqual(['a.lernpaket']);
  });

  it('tells a closed dialog from a failure, so no lost backup is reported as saved', async () => {
    const blob = new Blob(['x']);
    expect(await shareOrDownload(blob, 'a', appShareEnv(files({ saved: false }).n))).toBe(
      'cancelled',
    );
    await expect(
      shareOrDownload(blob, 'a', appShareEnv(files({ fail: true }).n)),
    ).rejects.toThrow();
  });
});
