import { getTableConfig, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { ownedByUser, scramVerifier } from './index.js';

describe('scramVerifier', () => {
  it('produces a verifier in the Postgres format and never contains the password', () => {
    const v = scramVerifier('secret-pw');
    expect(v).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(v).not.toContain('secret-pw');
  });

  it('is deterministic for a fixed salt and differs between salts', () => {
    const salt = Buffer.alloc(16, 1);
    expect(scramVerifier('a', salt)).toBe(scramVerifier('a', salt));
    expect(scramVerifier('a')).not.toBe(scramVerifier('a'));
  });
});

describe('ownedByUser', () => {
  it('declares a policy for kartei_app on the table', () => {
    const t = pgTable('probe', { userId: uuid('user_id') }, () => [ownedByUser('probe')]);
    const policy = getTableConfig(t).policies[0];
    expect(policy?.name).toBe('probe_owner');
    expect(policy?.for).toBe('all');
    expect(policy?.to).toMatchObject({ name: 'kartei_app' });
  });
});
