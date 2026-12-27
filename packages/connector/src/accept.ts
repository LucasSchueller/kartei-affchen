import {
  canEdit,
  generateCardsChecked,
  parseFields,
  type CardTypeRegistry,
} from '@kartei/card-types';
import { type Id, type KarteiStore } from '@kartei/core';
import { findSibling, type ProposalNote, type ProposalPayload } from './proposal.js';

export type AcceptStore = Pick<KarteiStore, 'decks' | 'notes' | 'importWriter'>;

/** Where accepted notes go: an existing deck, or the new one the proposal names. */
export type AcceptTarget = { deckId: Id } | 'new';

export interface AcceptResult {
  /** `null` if nothing was left to add, then no deck is created either. */
  deckId: Id | null;
  /** Notes that exist now, including those of an earlier, interrupted attempt. */
  added: number;
  /** Notes this app version cannot store (newer card type). */
  skipped: number;
  /** Notes of an earlier attempt the person has deleted since; they stay deleted. */
  deleted: number;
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
  const chosen = payload.notes.filter((n) => o.noteIds.has(n.id));
  // `notes.get` hides deleted notes, but their ids are taken.
  const known = await store.importWriter.findNotes({
    externalIds: [],
    ids: chosen.map((n) => n.id),
  });
  const gone = new Set(known.filter((n) => n.deletedAt !== null).map((n) => n.id));
  const wanted = chosen.filter((n) => !gone.has(n.id));
  const deleted = gone.size;
  if (wanted.length === 0) return { deckId: null, added: 0, skipped: 0, deleted };

  const deckId = await ensureDeck(store, payload, o.target);
  let added = 0;
  let skipped = 0;
  for (const note of wanted) {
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
  return { deckId, added, skipped, deleted };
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
  // The proposal's id is taken if that deck was created before and deleted since.
  const taken = (await store.importWriter.findDecks([deck.id])).length > 0;
  const created = await store.decks.create({
    ...(taken ? {} : { id: deck.id }),
    parentId,
    name: deck.name,
  });
  return created.id;
}
