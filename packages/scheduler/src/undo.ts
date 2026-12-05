import type { ReviewLog } from '@kartei/core';

/**
 * Logs of kind 'review' that no 'undo' log points at (ADR 0008). Order preserved.
 * Ids compare case-insensitively. An 'undo' only withdraws a log of the same card. An 'undo' whose target is unknown, is not a review,
 * or is itself an undo withdraws nothing (there is no undo of an undo).
 */
export function effectiveLogs(logs: readonly ReviewLog[]): ReviewLog[] {
  const key = (cardId: string, id: string): string => `${cardId.toLowerCase()}|${id.toLowerCase()}`;
  const withdrawn = new Set<string>();
  for (const l of logs) {
    if (l.kind === 'undo' && l.undoes !== undefined) withdrawn.add(key(l.cardId, l.undoes));
  }
  return logs.filter((l) => l.kind === 'review' && !withdrawn.has(key(l.cardId, l.id)));
}
