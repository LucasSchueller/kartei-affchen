import { cardIdFor, type Id, type KarteiStore } from '@kartei/core';
import type { CardSpec } from '@kartei/card-types';

/**
 * Cards of a note that the new card specs no longer produce and that have review logs.
 * Saving soft-deletes them (the learning state returns when the key reappears, ADR 0010 section 1).
 */
export async function droppedCardsWithLogs(
  store: KarteiStore,
  noteId: Id,
  specs: readonly CardSpec[],
): Promise<Id[]> {
  const kept = new Set(specs.map((spec) => cardIdFor(noteId, spec.key)));
  const dropped = (await store.cards.listByNotes([noteId])).filter((card) => !kept.has(card.id));
  const withLogs: Id[] = [];
  for (const card of dropped) {
    if ((await store.reviews.listByCard(card.id)).length > 0) withLogs.push(card.id);
  }
  return withLogs;
}
