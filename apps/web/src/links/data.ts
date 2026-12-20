import type { Id, KarteiStore, Link } from '@kartei/core';
import { noteTitle } from './summary';

export type LinkTarget =
  | { type: 'note'; noteId: Id; title: string | undefined; deckName: string | undefined }
  | { type: 'deck'; deckId: Id; deckName: string }
  | { type: 'tag'; tag: string };

/** One row of the link box: an outgoing link or a back reference (ADR 0019 section 3). */
export interface LinkItem {
  id: Id;
  /** `out`: the note links to the target; `in`: the target is the note that links here. */
  direction: 'out' | 'in';
  kind: string;
  /** Free text of the link. */
  note: string | undefined;
  target: LinkTarget;
  createdAt: string;
}

async function noteTarget(store: KarteiStore, noteId: Id): Promise<LinkTarget | undefined> {
  const note = await store.notes.get(noteId);
  // Deleted or missing notes are filtered when displaying (ADR 0019 section 1).
  if (!note) return undefined;
  const deck = await store.decks.get(note.deckId);
  return { type: 'note', noteId, title: noteTitle(note), deckName: deck?.name };
}

export async function outgoingTarget(
  store: KarteiStore,
  link: Link,
): Promise<LinkTarget | undefined> {
  if (link.to.noteId) return noteTarget(store, link.to.noteId);
  if (link.to.deckId) {
    const deck = await store.decks.get(link.to.deckId);
    return deck ? { type: 'deck', deckId: deck.id, deckName: deck.name } : undefined;
  }
  return link.to.tag === undefined ? undefined : { type: 'tag', tag: link.to.tag };
}

/**
 * Links and back references of a note. Outgoing links first, then back references (only note
 * to note links have one); each group by creation time. Targets that were deleted are left out.
 */
export async function loadLinkItems(store: KarteiStore, noteId: Id): Promise<LinkItem[]> {
  const [outgoing, incoming] = await Promise.all([
    store.links.listFrom(noteId),
    store.links.listTo(noteId),
  ]);
  const byCreated = (a: Link, b: Link) => a.createdAt.localeCompare(b.createdAt);
  const items: LinkItem[] = [];
  for (const link of [...outgoing].sort(byCreated)) {
    const target = await outgoingTarget(store, link);
    if (target) items.push(toItem(link, 'out', target));
  }
  for (const link of [...incoming].sort(byCreated)) {
    if (link.fromNoteId === noteId) continue;
    const target = await noteTarget(store, link.fromNoteId);
    if (target) items.push(toItem(link, 'in', target));
  }
  return items;
}

function toItem(link: Link, direction: 'out' | 'in', target: LinkTarget): LinkItem {
  return {
    id: link.id,
    direction,
    kind: link.kind,
    note: link.note && link.note.trim() !== '' ? link.note : undefined,
    target,
    createdAt: link.createdAt,
  };
}

/** Source notes that link to a deck (deck page "Linked from"); deleted sources are left out. */
export async function loadLinkedFromDeck(
  store: KarteiStore,
  deckId: Id,
): Promise<{ link: Link; source: Extract<LinkTarget, { type: 'note' }> }[]> {
  const out: { link: Link; source: Extract<LinkTarget, { type: 'note' }> }[] = [];
  for (const link of await store.links.listToDeck(deckId)) {
    const source = await noteTarget(store, link.fromNoteId);
    if (source?.type === 'note') out.push({ link, source });
  }
  return out;
}

/**
 * Candidates for the failure round (ADR 0019 section 3): first non-suspended card of each
 * linked note, outgoing before incoming, note targets only, each note once.
 */
export function linkedCardsFor(store: KarteiStore): (cardId: Id) => Promise<Id[]> {
  return async (cardId) => {
    const card = await store.cards.get(cardId);
    if (!card) return [];
    const noteId = card.noteId;
    const byCreated = (a: Link, b: Link) => a.createdAt.localeCompare(b.createdAt);
    const [outgoing, incoming] = await Promise.all([
      store.links.listFrom(noteId),
      store.links.listTo(noteId),
    ]);
    const noteIds: Id[] = [];
    for (const link of [...outgoing].sort(byCreated)) {
      if (link.to.noteId && link.to.noteId !== noteId) noteIds.push(link.to.noteId);
    }
    for (const link of [...incoming].sort(byCreated)) {
      if (link.fromNoteId !== noteId) noteIds.push(link.fromNoteId);
    }
    const out: Id[] = [];
    for (const id of new Set(noteIds)) {
      if (!(await store.notes.get(id))) continue;
      const cards = await store.cards.listByNotes([id]);
      const first = [...cards].sort((a, b) => a.ordinal - b.ordinal).find((c) => !c.suspended);
      if (first) out.push(first.id);
    }
    return out;
  };
}
