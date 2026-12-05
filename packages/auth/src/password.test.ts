import { describe, expect, it } from 'vitest';
import {
  checkPasswordPolicy,
  createPasswordHasher,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PasswordBusyError,
  type HashCore,
} from './password.js';

describe('password hasher', () => {
  const hasher = createPasswordHasher();

  it('produces an Argon2id PHC string with the OWASP parameters and verifies', async () => {
    const hash = await hasher.hash('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await hasher.verify(hash, 'correct horse battery')).toBe(true);
    expect(await hasher.verify(hash, 'correct horse batterz')).toBe(false);
  });

  it('rejects out-of-range lengths on hash and overlong input on verify', async () => {
    await expect(hasher.hash('a'.repeat(PASSWORD_MIN - 1))).rejects.toThrow(RangeError);
    await expect(hasher.hash('x'.repeat(PASSWORD_MAX + 1))).rejects.toThrow(RangeError);
    const hash = await hasher.hash('x'.repeat(PASSWORD_MAX));
    expect(await hasher.verify(hash, 'x'.repeat(PASSWORD_MAX))).toBe(true);
    expect(await hasher.verify(hash, 'x'.repeat(PASSWORD_MAX + 1))).toBe(false);
  });

  it('treats a malformed hash as a failed check', async () => {
    expect(await hasher.verify('not-a-hash', 'whatever1')).toBe(false);
  });

  it('runs at most 2 operations at the same time', async () => {
    let active = 0;
    let peak = 0;
    const core: HashCore = {
      hash: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
        return 'h';
      },
      verify: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
        return true;
      },
    };
    const limited = createPasswordHasher({ core });
    await Promise.all([
      ...Array.from({ length: 6 }, () => limited.hash('longenough')),
      ...Array.from({ length: 6 }, () => limited.verify('h', 'longenough')),
    ]);
    expect(peak).toBe(2);
    expect(active).toBe(0);
  });

  it('releases the slot when an operation fails', async () => {
    const core: HashCore = {
      hash: () => Promise.reject(new Error('boom')),
      verify: () => Promise.resolve(true),
    };
    const one = createPasswordHasher({ core, concurrency: 1 });
    await expect(one.hash('longenough')).rejects.toThrow('boom');
    expect(await one.verify('h', 'longenough')).toBe(true);
  });
});

describe('checkPasswordPolicy', () => {
  it('accepts a normal password and rejects short, long and common ones', () => {
    expect(checkPasswordPolicy('tulpe-Wiese-42')).toBeNull();
    expect(checkPasswordPolicy('abc123')).toBe('too_short');
    expect(checkPasswordPolicy('x'.repeat(PASSWORD_MAX + 1))).toBe('too_long');
    expect(checkPasswordPolicy('Password123')).toBe('common');
    expect(checkPasswordPolicy('12345678')).toBe('common');
  });
});

describe('password hasher under load and normalization', () => {
  it('rejects a flood beyond the queue limit and works normally afterwards', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const core: HashCore = {
      hash: () => Promise.resolve('h'),
      verify: async () => {
        await gate;
        return true;
      },
    };
    const h = createPasswordHasher({ core, concurrency: 1, maxQueue: 2, maxWaitMs: 5000 });
    const calls = Array.from({ length: 6 }, () =>
      h.verify('h', 'longenough').then(
        () => 'ok',
        (e: unknown) => (e instanceof PasswordBusyError ? 'busy' : 'other'),
      ),
    );
    // 1 running + 2 queued are accepted, the other 3 are rejected immediately
    await new Promise((r) => setTimeout(r, 20));
    release();
    const results = await Promise.all(calls);
    expect(results.filter((r) => r === 'busy')).toHaveLength(3);
    expect(results.filter((r) => r === 'ok')).toHaveLength(3);
    expect(await h.verify('h', 'longenough')).toBe(true);
  });

  it('rejects waiters after the wait limit', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const core: HashCore = {
      hash: () => Promise.resolve('h'),
      verify: async () => {
        await gate;
        return true;
      },
    };
    const h = createPasswordHasher({ core, concurrency: 1, maxWaitMs: 20 });
    const first = h.verify('h', 'longenough');
    await expect(h.verify('h', 'longenough')).rejects.toBeInstanceOf(PasswordBusyError);
    release();
    expect(await first).toBe(true);
    expect(await h.verify('h', 'longenough')).toBe(true);
  });

  it('treats NFC and NFD forms of the same password as equal', async () => {
    const hasher = createPasswordHasher({ params: { memoryCost: 8, timeCost: 1, parallelism: 1 } });
    const nfc = 'Gr\u00fc\u00dfe-M\u00e4use';
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    const hash = await hasher.hash(nfd);
    expect(await hasher.verify(hash, nfc)).toBe(true);
    expect(checkPasswordPolicy(nfd)).toBe(checkPasswordPolicy(nfc));
  });
});
