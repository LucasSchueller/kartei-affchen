import { createLogger } from '@kartei/log';
import { describe, expect, it, vi } from 'vitest';
import { runCli, type CliDeps } from './cli.js';
import { startMaintenance } from './maintenance.js';

function setup(): { deps: CliDeps; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const deps: CliDeps = {
    auth: {
      createResetLink: (email) =>
        Promise.resolve(email === 'known@example.org' ? 'http://x/passwort-neu#t=r' : null),
      admin: {
        createInvitation: (email) =>
          Promise.resolve(
            email === 'taken@example.org'
              ? { ok: false as const, status: 409, error: 'email_taken' as const }
              : {
                  ok: true as const,
                  setCookie: [],
                  value: {
                    invitation: {} as never,
                    link: 'http://x/einladung#t=i',
                    mailed: false,
                  },
                },
          ),
        unlockUser: (t) => Promise.resolve('email' in t && t.email === 'known@example.org'),
      },
    },
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  };
  return { deps, out, err };
}

describe('runCli', () => {
  it('prints only the link on stdout and exits 0', async () => {
    const { deps, out, err } = setup();
    expect(await runCli(['invite', 'new@example.org'], deps)).toBe(0);
    expect(await runCli(['reset-link', 'known@example.org'], deps)).toBe(0);
    expect(await runCli(['unlock', 'known@example.org'], deps)).toBe(0);
    expect(out).toEqual(['http://x/einladung#t=i', 'http://x/passwort-neu#t=r']);
    expect(err).toEqual([]);
  });

  it('exits 1 for failures and 2 for wrong usage, without printing a link', async () => {
    const { deps, out, err } = setup();
    expect(await runCli(['invite', 'taken@example.org'], deps)).toBe(1);
    expect(await runCli(['reset-link', 'ghost@example.org'], deps)).toBe(1);
    expect(await runCli(['unlock', 'ghost@example.org'], deps)).toBe(1);
    expect(await runCli(['frobnicate', 'a@example.org'], deps)).toBe(2);
    expect(await runCli([], deps)).toBe(2);
    expect(await runCli(['invite', 'not-an-address'], deps)).toBe(2);
    expect(await runCli(['invite', 'a@example.org', 'extra'], deps)).toBe(2);
    expect(out).toEqual([]);
    expect(err).toHaveLength(7);
  });
});

describe('startMaintenance', () => {
  it('runs at once, repeats, survives a failure and stops', async () => {
    vi.useFakeTimers();
    try {
      const log = createLogger({ scope: 'test', level: 'error', sinks: [] });
      const maintenance = vi
        .fn()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValue({ skipped: false });
      const handle = startMaintenance({ maintenance }, log, { intervalMs: 1000 });
      expect(maintenance).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2000);
      expect(maintenance).toHaveBeenCalledTimes(3);
      handle.stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(maintenance).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
