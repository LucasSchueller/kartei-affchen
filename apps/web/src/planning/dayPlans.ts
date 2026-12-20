import type { KarteiStore } from '@kartei/core';
import type { DayKindView } from './dayKinds';

/** Sets the day kind of a date; one record per date is reused (the store resolves duplicates). */
export async function setDayKind(
  store: KarteiStore,
  date: string,
  kind: Pick<DayKindView, 'key' | 'minutes'>,
): Promise<void> {
  const existing = await store.dayPlans.getForDate(date);
  const minutes = kind.minutes ?? 0;
  if (existing) await store.dayPlans.update(existing.id, { kind: kind.key, minutes });
  else await store.dayPlans.create({ date, kind: kind.key, minutes });
}

/** Back to the default budget: removes the plan of the date. */
export async function clearDayKind(store: KarteiStore, date: string): Promise<void> {
  const existing = await store.dayPlans.getForDate(date);
  if (existing) await store.dayPlans.softDelete(existing.id);
}
