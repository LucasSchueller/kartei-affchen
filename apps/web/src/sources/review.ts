import type { Id, KarteiStore } from '@kartei/core';

/** Cards of all live notes that cite the source. */
export async function cardsCiting(store: KarteiStore, sourceId: Id): Promise<Id[]> {
  const decks = await store.decks.list();
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  const citing = notes.filter((n) => n.sources.some((ref) => ref.sourceId === sourceId));
  const cards = await store.cards.listByNotes(citing.map((n) => n.id));
  return cards.map((c) => c.id);
}

/** A new, non-empty version. Removing the version is not a new edition. */
export function versionChanged(before: string | undefined, after: string | undefined): boolean {
  const next = after?.trim() ?? '';
  return next !== '' && next !== (before?.trim() ?? '');
}

/** Card browser query for the marked cards of a source (syntax in docs/kartenbrowser.md). */
export function reviewQuery(short: string): string {
  const value = /\s/.test(short) ? `"${short}"` : short;
  return `quelle:${value} ist:prüfen`;
}
