import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { KarteiStore } from '@kartei/core';
import { dayBudget } from '@kartei/scheduler';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setDayKind } from './dayPlans';

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
});

describe('setDayKind', () => {
  it('stores "no limit" as null so the budget stays unlimited after the kind is deleted', async () => {
    await setDayKind(store, '2026-12-21', { key: 'gone', minutes: null });
    const plans = await store.dayPlans.list();
    expect(plans[0]?.minutes).toBeNull();
    expect(dayBudget('2026-12-21', plans, [], 30)).toBeNull();
  });

  it('overwrites an existing limit with null', async () => {
    await setDayKind(store, '2026-12-21', { key: 'short', minutes: 15 });
    await setDayKind(store, '2026-12-21', { key: 'free', minutes: null });
    const plans = await store.dayPlans.list();
    expect(plans).toHaveLength(1);
    expect(plans[0]?.minutes).toBeNull();
  });
});
