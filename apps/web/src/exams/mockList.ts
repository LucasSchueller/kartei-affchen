import type { Id } from '@kartei/core';
import { logger } from '../errors/logger';

// Card list for "practise the wrong ones now": it lives for this tab only and never leaves it.
const PREFIX = 'kartei.mockList.';

/** Stores the list; false if the browser refuses storage (private mode). */
export function saveMockList(id: Id, cardIds: readonly Id[]): boolean {
  try {
    window.sessionStorage.setItem(PREFIX + id, JSON.stringify(cardIds));
    return true;
  } catch (err) {
    logger.warn('mock exam list not stored', { err });
    return false;
  }
}

export function readMockList(id: Id): Id[] {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + id);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
  } catch (err) {
    logger.warn('mock exam list not read', { err });
    return [];
  }
}
