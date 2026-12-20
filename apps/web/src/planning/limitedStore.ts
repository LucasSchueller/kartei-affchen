import type { Deck, Id, KarteiStore } from '@kartei/core';
import type { TFunction } from 'i18next';
import { newCardsAllowedToday } from './budget';
import { loadPlanningContext } from './context';

/** Wraps `target` so that `patch` can replace single properties; methods stay bound to the target. */
function overlay<T extends object>(target: T, patch: Partial<Record<keyof T, unknown>>): T {
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in patch) return patch[prop as keyof T];
      const value: unknown = Reflect.get(obj, prop, obj);
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(obj)
        : value;
    },
  });
}

/**
 * The store a normal session reads from: with a day budget the daily limit of new cards of the
 * root deck is lowered to what the budget allows (ADR 0019 section 5). Nothing is written, due
 * dates stay untouched. Without a budget the store is returned as it is.
 */
export async function withBudgetLimit(
  store: KarteiStore,
  rootDeckId: Id,
  t: TFunction,
  now: Date = new Date(),
): Promise<KarteiStore> {
  const allowed = newCardsAllowedToday(await loadPlanningContext(store, now, t), rootDeckId);
  if (!allowed || allowed.limit >= allowed.resolvedNewPerDay) return store;
  const cap = allowed.limit;
  const decks = overlay(store.decks, {
    list: async (): Promise<Deck[]> =>
      (await store.decks.list()).map((d) =>
        d.id === rootDeckId ? { ...d, overrides: { ...d.overrides, newPerDay: cap } } : d,
      ),
  });
  return overlay(store, { decks });
}
