import { generateCardsChecked } from '@kartei/card-types';
import type { GlossaryEntry, Id, KarteiStore } from '@kartei/core';
import { cardTypeRegistry } from '../card-types/registry';

export type CardVariant = 'term' | 'latin';

/** Idempotency key of a card made from a glossary entry (ADR 0019 section 2). */
export const glossaryExternalId = (entryId: Id, variant: CardVariant): string =>
  `glossary:${entryId}:${variant}`;

export interface LearnAsCardsResult {
  created: number;
  /** Cards that already existed. */
  existing: number;
  /** Entries without an explanation (nothing to put on the back). */
  incomplete: number;
}

/**
 * Creates basic notes from glossary entries in `deckId`: front term, back short explanation and,
 * with `withLatin`, a second note Latin to term. Notes are found by `externalId` in all decks, so
 * a second run (or a moved note) never creates duplicates.
 */
export async function learnEntriesAsCards(
  store: KarteiStore,
  o: { entries: readonly GlossaryEntry[]; deckId: Id; withLatin: boolean },
): Promise<LearnAsCardsResult> {
  const def = cardTypeRegistry.get('basic');
  if (!def) throw new Error('basic card type missing');
  const decks = await store.decks.list();
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  const known = new Set(notes.flatMap((n) => (n.externalId ? [n.externalId] : [])));
  const result: LearnAsCardsResult = { created: 0, existing: 0, incomplete: 0 };
  for (const entry of o.entries) {
    const back = entry.short.trim() || entry.long?.trim() || '';
    const wanted: { variant: CardVariant; front: string; back: string }[] = [
      { variant: 'term', front: entry.term, back },
    ];
    if (o.withLatin && entry.latin?.trim()) {
      wanted.push({ variant: 'latin', front: entry.latin.trim(), back: entry.term });
    }
    for (const w of wanted) {
      const externalId = glossaryExternalId(entry.id, w.variant);
      if (known.has(externalId)) {
        result.existing++;
        continue;
      }
      if (w.back === '') {
        result.incomplete++;
        continue;
      }
      const fields = { front: w.front, back: w.back, reverse: false };
      await store.notes.create(
        {
          deckId: o.deckId,
          type: def.id,
          typeVersion: def.version,
          fields,
          tags: [],
          tier: 'kern',
          sources: entry.sources,
          externalId,
        },
        generateCardsChecked(def, fields),
      );
      known.add(externalId);
      result.created++;
    }
  }
  return result;
}
