import { describe, expect, it } from 'vitest';
import { detectDataLoss } from './data-loss.js';
import {
  ChangeRecordSchema,
  MAX_RECORD_BYTES,
  PULL_MAX_ITEMS,
  PUSH_MAX_ITEMS,
  PullResponseSchema,
  PushRequestSchema,
  SYNC_PROTOCOL_VERSION,
  checkProtocolVersion,
  isRecordTooLarge,
} from './messages.js';
import { formatHlc } from './hlc.js';
import { SETTINGS_RECORD_ID } from './fields.js';

const U = '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01';
const change = {
  t: 'decks' as const,
  id: U,
  f: { name: { h: formatHlc({ ms: 1, counter: 0, node: U }), v: 'x' } },
};
const log = { id: U, cardId: U, extra: 1 };

describe('ADR 0017 section 6: message schemas', () => {
  it('accepts exactly 500 push entries and rejects 501', () => {
    const ok = {
      deviceId: U,
      instanceId: U,
      changes: Array(300).fill(change),
      logs: Array(200).fill(log),
    };
    expect(PushRequestSchema.safeParse(ok).success).toBe(true);
    expect(PushRequestSchema.safeParse({ ...ok, logs: Array(201).fill(log) }).success).toBe(false);
    expect(PUSH_MAX_ITEMS).toBe(500);
  });

  it('rejects more than 1000 pull entries, keeps unknown log fields', () => {
    const base = { instanceId: U, serverTime: 1, cursor: 1, hasMore: false, purged: [] };
    const ok = PullResponseSchema.parse({
      ...base,
      changes: Array(600).fill(change),
      logs: Array(400).fill(log),
    });
    expect(ok.logs[0]).toMatchObject({ extra: 1 });
    expect(
      PullResponseSchema.safeParse({
        ...base,
        changes: Array(600).fill(change),
        logs: Array(401).fill(log),
      }).success,
    ).toBe(false);
    expect(PULL_MAX_ITEMS).toBe(1000);
  });

  it('change records require a valid HLC, a known table and non-empty paths; settings id is valid', () => {
    expect(ChangeRecordSchema.safeParse({ ...change, id: SETTINGS_RECORD_ID }).success).toBe(true);
    expect(ChangeRecordSchema.safeParse({ ...change, f: { a: { h: 'bad' } } }).success).toBe(false);
    expect(ChangeRecordSchema.safeParse({ ...change, t: 'sessions' }).success).toBe(false);
    expect(ChangeRecordSchema.safeParse({ ...change, f: { '': change.f.name } }).success).toBe(
      false,
    );
  });

  it('accepts current and previous protocol version only', () => {
    expect(checkProtocolVersion(String(SYNC_PROTOCOL_VERSION))).toEqual({ ok: true });
    expect(checkProtocolVersion(null)).toMatchObject({
      ok: false,
      maxVersion: SYNC_PROTOCOL_VERSION,
    });
    expect(checkProtocolVersion('abc').ok).toBe(false);
    expect(checkProtocolVersion(String(SYNC_PROTOCOL_VERSION + 1)).ok).toBe(false);
    expect(checkProtocolVersion('0').ok).toBe(false);
  });

  it('detects oversized records', () => {
    const big = { ...change, f: { a: { h: change.f.name.h, v: 'x'.repeat(MAX_RECORD_BYTES) } } };
    expect(isRecordTooLarge(big)).toBe(true);
    expect(isRecordTooLarge(change)).toBe(false);
  });
});

describe('ADR 0017 section 9: detectDataLoss', () => {
  const I1 = '11111111-1111-4111-8111-111111111111';
  const I2 = '22222222-2222-4222-8222-222222222222';
  it('ok for a known device within its high-water mark', () => {
    expect(
      detectDataLoss(
        { cursor: 5, lastPushSeq: 7, instanceId: I1 },
        { instanceId: I1, deviceHighWater: 7 },
      ),
    ).toBe('ok');
  });
  it('dataLoss on a different instance id', () => {
    expect(
      detectDataLoss(
        { cursor: 0, lastPushSeq: 0, instanceId: I1 },
        { instanceId: I2, deviceHighWater: 0 },
      ),
    ).toBe('dataLoss');
  });
  it('dataLoss when cursor or lastPushSeq exceeds high water, even with the same instance', () => {
    const s = { instanceId: I1, deviceHighWater: 10 };
    expect(detectDataLoss({ cursor: 11, lastPushSeq: 0, instanceId: I1 }, s)).toBe('dataLoss');
    expect(detectDataLoss({ cursor: 0, lastPushSeq: 11, instanceId: I1 }, s)).toBe('dataLoss');
  });
  it('missing device row: newDevice at cursor 0, dataLoss otherwise', () => {
    const s = { instanceId: I1, deviceHighWater: null };
    expect(detectDataLoss({ cursor: 0, lastPushSeq: 0, instanceId: null }, s)).toBe('newDevice');
    expect(detectDataLoss({ cursor: 3, lastPushSeq: 0, instanceId: I1 }, s)).toBe('dataLoss');
  });
  it('a device that never saw an instance is not data loss', () => {
    expect(
      detectDataLoss(
        { cursor: 0, lastPushSeq: 0, instanceId: null },
        { instanceId: I1, deviceHighWater: 4 },
      ),
    ).toBe('ok');
  });
});
