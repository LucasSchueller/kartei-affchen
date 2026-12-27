import {
  canEdit,
  generateCardsChecked,
  parseFields,
  type CardTypeRegistry,
} from '@kartei/card-types';
import { type Id, type KarteiStore } from '@kartei/core';
import { findSibling, type ProposalNote, type ProposalPayload } from './proposal.js';

export type AcceptStore = Pick<KarteiStore, 'decks' | 'notes'>;

/** Where accepted notes go: an existing deck, or the new one the proposal names. */
export type AcceptTarget = { deckId: Id } | 'new';

export interface AcceptResult {
  deckId: Id;
  /** Notes that exist now, including those of an earlier, interrupted attempt. */
  added: number;
  /** Notes this app version cannot store (newer card type). */
  skipped: number;
}

/** True if this app version can store and show the note. */
export function isUsable(note: ProposalNote, registry: CardTypeRegistry): boolean {
  const def = registry.get(note.type);
  if (def === undefined || !canEdit(def, note)) return false;
  try {
    return generateCardsChecked(def, parseFields(def, note.fields, note.typeVersion)).length > 0;
  } catch {
    // Fields this version does not understand: the caller reports the note as unusable.
    return false;
  }
}

/**
 * Turns a proposal into notes through the normal repositories, so clocks, outbox and sync work as
 * for cards made by hand. Existing data is never changed: notes are only ever added, under the ids
 * fixed in the proposal. A second run (interrupted, or on another device) therefore adds nothing
 * twice.
 */
export async function acceptProposal(
  store: AcceptStore,
  registry: CardTypeRegistry,
  payload: ProposalPayload,
  o: { target: AcceptTarget; noteIds: ReadonlySet<Id> },
): Promise<AcceptResult> {
  const deckId = await ensureDeck(store, payload, o.target);
  let added = 0;
  let skipped = 0;
  for (const note of payload.notes) {
    if (!o.noteIds.has(note.id)) continue;
    const def = registry.get(note.type);
    if (!def || !isUsable(note, registry)) {
      skipped += 1;
      continue;
    }
    if (await store.notes.get(note.id)) {
      added += 1;
      continue;
    }
    const fields = parseFields(def, note.fields, note.typeVersion);
    await store.notes.create(
      {
        id: note.id,
        deckId,
        type: note.type,
        typeVersion: def.version,
        fields: fields as Record<string, unknown>,
        tags: note.tags,
        tier: note.tier,
        sources: [],
      },
      generateCardsChecked(def, fields),
    );
    added += 1;
  }
  return { deckId, added, skipped };
}

async function ensureDeck(
  store: AcceptStore,
  payload: ProposalPayload,
  target: AcceptTarget,
): Promise<Id> {
  if (target !== 'new') return target.deckId;
  const deck = payload.deck;
  if (deck?.kind !== 'new') throw new Error('the proposal has no new deck');
  if (await store.decks.get(deck.id)) return deck.id;
  const decks = await store.decks.list();
  // The parent may be gone by now, then the deck becomes a root.
  const parentId =
    deck.parentId !== null && decks.some((d) => d.id === deck.parentId) ? deck.parentId : null;
  // Two proposals for the same new deck share it.
  const sibling = findSibling(decks, parentId, deck.name);
  if (sibling) return sibling.id;
  const created = await store.decks.create({ id: deck.id, parentId, name: deck.name });
  return created.id;
}
