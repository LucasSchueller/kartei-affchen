import type { KarteiStore } from '@kartei/core';
import type { TFunction } from 'i18next';
import { logger } from '../errors/logger';
import { todayBudget } from './budget';
import { loadPlanningContext } from './context';

const KEY = 'kartei.gentleEnd';

/** The day on which the gentle end was last offered (device-local, once per study day). */
export function lastOffered(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch (err) {
    logger.warn('gentle end marker not readable', { err });
    return null;
  }
}

export function markOffered(date: string): void {
  try {
    window.localStorage.setItem(KEY, date);
  } catch (err) {
    // Without storage the offer may repeat; that is harmless.
    logger.warn('gentle end marker not saved', { err });
  }
}

/**
 * Whether the learned time of today has reached the budget (ADR 0019 section 5, point 4) and
 * the gentle end has not been offered yet today. Returns the study day to mark, or null.
 */
export async function gentleEndDue(
  store: KarteiStore,
  t: TFunction,
  now: Date = new Date(),
): Promise<string | null> {
  const ctx = await loadPlanningContext(store, now, t);
  const budget = todayBudget(ctx);
  if (budget.minutes === null || budget.minutes <= 0) return null;
  if (budget.learnedSeconds < budget.minutes * 60) return null;
  return lastOffered() === ctx.today ? null : ctx.today;
}
