import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildErrorReport,
  createLogger,
  DEFAULT_REDACT,
  jsonLineSink,
  ringBufferSink,
  serializeError,
  type LogEntry,
  type ReportEnv,
} from './index.js';

const clock = () => new Date('2026-12-05T10:00:00.000Z');
const env: ReportEnv = {
  appVersion: '1.0.0',
  buildTime: '2026-12-05T09:00:00Z',
  userAgent: 'UA',
  language: 'de',
  screen: '800x600',
  storage: { usage: 1, quota: 2 },
  dbVersion: 3,
};
function setup(level: 'debug' | 'info' | 'warn' | 'error' = 'debug') {
  const ring = ringBufferSink(50);
  const log = createLogger({ scope: 'app', level, sinks: [ring], clock });
  return { ring, log };
}

describe('logger', () => {
  it('filters by level', () => {
    const { ring, log } = setup('warn');
    log.debug('a');
    log.info('b');
    log.warn('c');
    log.error('d');
    expect(ring.entries().map((e) => e.msg)).toEqual(['c', 'd']);
  });

  it('child binds fields and scope', () => {
    const { ring, log } = setup();
    log.child({ cardId: 'c1', scope: 'sync' }).info('x', { ms: 3 });
    expect(ring.entries()[0]).toMatchObject({
      scope: 'sync',
      t: '2026-12-05T10:00:00.000Z',
      fields: { cardId: 'c1', ms: 3 },
    });
  });

  it('redacts blocked keys and keeps ids, codes, durations', () => {
    const { ring, log } = setup();
    log.info('x', {
      front: 'secret card',
      email: 'a@b.de',
      token: 't',
      url: 'http://x',
      cardId: 'c',
      code: 'stale',
      ms: 5,
    });
    expect(ring.entries()[0]?.fields).toEqual({
      front: '[redacted]',
      email: '[redacted]',
      token: '[redacted]',
      url: '[redacted]',
      cardId: 'c',
      code: 'stale',
      ms: 5,
    });
  });

  it('redacts nested objects and arrays', () => {
    const { ring, log } = setup();
    const f = { deck: { back: 'B', n: 1, list: [{ note: 'N', id: 'i' }, 'ok'] } };
    log.info('x', f as never);
    expect(ring.entries()[0]?.fields).toEqual({
      deck: { back: '[redacted]', n: 1, list: [{ note: '[redacted]', id: 'i' }, 'ok'] },
    });
  });

  it('survives cyclic objects', () => {
    const { ring, log } = setup();
    const a: Record<string, unknown> = { id: 1 };
    a.self = a;
    a.arr = [a];
    log.info('x', { a } as never);
    expect(JSON.stringify(ring.entries()[0])).toContain('[circular]');
  });

  it('serializes Error values with cause, redacting and scrubbing', () => {
    const { ring, log } = setup();
    const cause = new Error('inner https://u:pw@host/x');
    const e = new Error('outer', { cause });
    log.info('x', { thing: e, ctx: { cause: { text: 'TOPSECRET' } } } as never);
    const s = JSON.stringify(ring.entries()[0]);
    expect(s).not.toContain('pw@');
    expect(s).toContain('inner');
    expect(s).not.toContain('TOPSECRET');
  });

  it('serializeError keeps code, truncates message, ignores non-error content', () => {
    const e = Object.assign(new Error('x'.repeat(500)), { code: 'stale' });
    const s = serializeError(e);
    expect(s.code).toBe('stale');
    expect(s.message.length).toBeLessThanOrEqual(301);
    expect(JSON.stringify(serializeError({ front: 'SECRET' }))).not.toContain('SECRET');
  });

  it('puts err into entry.err, not fields', () => {
    const { ring, log } = setup();
    log.error('boom', { err: Object.assign(new Error('m'), { code: 'network' }), ms: 1 });
    const e = ring.entries()[0];
    expect(e?.err?.code).toBe('network');
    expect(e?.fields).toEqual({ ms: 1 });
  });

  it('a throwing sink does not break the others', () => {
    const ring = ringBufferSink(2);
    const log = createLogger({
      scope: 's',
      level: 'info',
      sinks: [
        {
          write: () => {
            throw new Error('x');
          },
        },
        ring,
      ],
    });
    log.info('ok');
    expect(ring.entries()).toHaveLength(1);
  });
});

describe('sinks', () => {
  it('ring buffer keeps exactly the newest capacity entries, oldest first', () => {
    const ring = ringBufferSink(3);
    const log = createLogger({ scope: 's', level: 'info', sinks: [ring], clock });
    for (let i = 0; i < 7; i++) log.info(`m${i}`);
    expect(ring.entries().map((e) => e.msg)).toEqual(['m4', 'm5', 'm6']);
    ring.clear();
    expect(ring.entries()).toEqual([]);
    log.info('again');
    expect(ring.entries()).toHaveLength(1);
    expect(() => ringBufferSink(0)).toThrow(RangeError);
  });

  it('jsonLineSink writes one valid JSON line per entry', () => {
    const lines: string[] = [];
    const log = createLogger({
      scope: 's',
      level: 'info',
      sinks: [jsonLineSink((l) => lines.push(l))],
      clock,
    });
    log.info('a', { ms: 1 });
    log.warn('b\nc');
    expect(lines).toHaveLength(2);
    for (const l of lines) {
      expect(l).not.toContain('\n');
      expect(JSON.parse(l)).toHaveProperty('level');
    }
  });
});

describe('buildErrorReport', () => {
  it('is JSON serializable and scrubs URL credentials everywhere', () => {
    const bad: LogEntry = {
      t: 't',
      level: 'error',
      scope: 's',
      msg: 'see postgres://admin:hunter2@db:5432/x',
      fields: { host: 'https://me:hunter2@example.org/p', front: 'LEARN' },
      err: {
        name: 'E',
        message: 'fail https://me:hunter2@example.org',
        stack: 'at x (https://me:hunter2@h/f.js)',
      },
    };
    const r = buildErrorReport({
      error: new Error('top https://a:hunter2@h'),
      entries: [bad],
      env: { ...env, userAgent: 'UA https://a:hunter2@h' },
      clock,
    });
    const s = JSON.stringify(r);
    expect(JSON.parse(s)).toEqual(r);
    expect(s).not.toContain('hunter2');
    expect(s).not.toContain('LEARN');
    expect(r).toMatchObject({
      format: 'kartei-fehlerbericht',
      version: 1,
      createdAt: '2026-12-05T10:00:00.000Z',
    });
    expect(buildErrorReport({ entries: [], env }).error).toBeNull();
  });

  it('never contains a value of a blocked field (property)', () => {
    const blocked = fc.constantFrom(
      'text',
      'front',
      'back',
      'content',
      'note',
      'answer',
      'email',
      'password',
      'token',
      'secret',
      'cookie',
      'authorization',
      'url',
      'query',
    );
    const key = fc
      .tuple(fc.string({ maxLength: 4 }), blocked, fc.boolean())
      .map(([p, b, up]) => `${p}.${up ? b.toUpperCase() : b}`);
    fc.assert(
      fc.property(fc.array(key, { minLength: 1, maxLength: 5 }), fc.boolean(), (keys, nest) => {
        const secret = 'ZQXSECRETVALUE9';
        const fields: Record<string, unknown> = {};
        keys.forEach((k, i) => {
          fields[k] = nest ? { inner: [`${secret}${i}`] } : `${secret}${i}`;
        });
        const { ring, log } = setup();
        log.info('x', fields as never);
        const r = buildErrorReport({ entries: ring.entries(), env, clock });
        expect(DEFAULT_REDACT(keys[0] ?? '')).toBe(true);
        expect(JSON.stringify(r)).not.toContain(secret);
      }),
    );
  });
});

describe('hardening', () => {
  it('keeps the frames Safari and Firefox write', () => {
    const e = new Error('LEARNCONTENT');
    e.stack =
      'save@https://app.example/assets/index.js:1:200\n@https://app.example/assets/index.js:2:3\nLEARNCONTENT\nmail me@example.org';
    expect(serializeError(e).stack).toBe(
      'save@https://app.example/assets/index.js:1:200\n@https://app.example/assets/index.js:2:3',
    );
  });

  it('stack keeps only frames, never the header with the message', () => {
    const e = new Error('m');
    e.stack = 'Error: LEARNCONTENT\n    at f (file.js:1:1)\n    at g (file.js:2:2)';
    const s = serializeError(e);
    expect(s.stack).toBe('    at f (file.js:1:1)\n    at g (file.js:2:2)');
    const huge = new Error('x');
    huge.stack = `Error: x\n${'    at a (b.js:1:1)\n'.repeat(500)}`;
    expect(serializeError(huge).stack?.length).toBeLessThanOrEqual(2001);
    const { ring, log } = setup();
    const outer = new Error('o', { cause: e });
    log.info('x', { outer } as never);
    expect(JSON.stringify(ring.entries())).not.toContain('LEARNCONTENT');
    const r = buildErrorReport({
      entries: [
        {
          t: 't',
          level: 'error',
          scope: 's',
          msg: 'm',
          fields: {},
          err: { name: 'E', message: 'm', stack: 'E: LEARNCONTENT\n    at z (z.js:1:1)' },
        },
      ],
      env,
    });
    expect(JSON.stringify(r)).not.toContain('LEARNCONTENT');
    expect(r.log[0]?.err?.stack).toBe('    at z (z.js:1:1)');
  });

  it('removes credentials up to the last @ of the authority', () => {
    const { ring, log } = setup();
    log.info('x', { h: 'go https://u:p@ss@host/x?a=b@c and ftp://x:y@h' });
    const s = JSON.stringify(ring.entries());
    expect(s).not.toMatch(/ss@|u:p|x:y/);
    expect(s).toContain('host/x');
  });

  it('hides sensitive query parameters inside strings', () => {
    const { ring, log } = setup();
    log.info('x', { h: 'https://h/p?id=7&token=ABC123&api_key=KEY1&sig=S1&code=C1#f' });
    const s = JSON.stringify(ring.entries());
    for (const v of ['ABC123', 'KEY1', 'S1', 'C1']) expect(s).not.toContain(v);
    expect(s).toContain('id=7');
  });

  it('logger never throws on hostile values', () => {
    const { ring, log } = setup();
    const getter = {
      get boom(): string {
        throw new Error('nope');
      },
      ok: 1,
    };
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('nope');
        },
      },
    );
    const err = new Error('x');
    Object.defineProperty(err, 'message', {
      get() {
        throw new Error('nope');
      },
    });
    expect(() => {
      log.info('x', { getter, proxy } as never);
      log.error('y', { err });
      log.error('z', { err: proxy });
    }).not.toThrow();
    const entries = ring.entries();
    expect(entries).toHaveLength(3);
    expect(JSON.stringify(entries[0])).toContain('[unserializable]');
  });

  it('matches content keys by word, secrets by part', () => {
    for (const k of [
      'answer',
      'cardAnswer',
      'front_text',
      'userEmail',
      'apiKey',
      'api_key',
      'Authorization',
      'x-cookie',
      'sessionToken',
      'sessionSecret',
      'session_key',
      'sid',
    ]) {
      expect(DEFAULT_REDACT(k), k).toBe(true);
    }
    for (const k of [
      'answerCount',
      'cardId',
      'deckId',
      'sessionId',
      'code',
      'ms',
      'feedback',
      'context',
    ]) {
      expect(DEFAULT_REDACT(k), k).toBe(false);
    }
  });

  it('bounds strings, arrays, objects', () => {
    const { ring, log } = setup();
    const big: Record<string, number> = {};
    for (let i = 0; i < 200; i++) big[`k${i}`] = i;
    log.info('x', {
      s: 'a'.repeat(100000),
      arr: Array.from({ length: 1000 }, (_, i) => i),
      big,
    } as never);
    const f = ring.entries()[0]?.fields as Record<string, unknown>;
    expect((f.s as string).length).toBeLessThanOrEqual(1001);
    expect((f.arr as unknown[]).length).toBe(51);
    expect(Object.keys(f.big as object).length).toBe(51);
  });

  it('report uses the supplied redact predicate', () => {
    const r = buildErrorReport({
      entries: [
        { t: 't', level: 'info', scope: 's', msg: 'm', fields: { custom: 'V', front: 'F' } },
      ],
      env,
      redact: (k) => k === 'custom',
    });
    expect(r.log[0]?.fields).toEqual({ custom: '[redacted]', front: 'F' });
  });
});
