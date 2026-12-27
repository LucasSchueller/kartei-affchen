import type { Deck, Id, ImportWriter } from '@kartei/core';
import { matchNotes, type DeckRef, type NoteRef } from './replace.js';

/*
 * What an import finds deleted here (ADR 0032): normally it stays deleted, with
 * `ApplyImportOptions.restore` it comes back. The preview and `applyImport` share the deck rules.
 */

/** Option of `applyImport`: notes of the file that were deleted here come back with their decks. */
export interface RestoreDeleted {
  /** 'keep': with the learning state they had. 'discard': as new cards (writes 'reset' logs). */
  progress: 'keep' | 'discard';
  /** For the 'reset' logs. */
  deviceId: Id;
}

type DeckState = Pick<Deck, 'id' | 'parentId' | 'deletedAt'>;

/**
 * The deleted decks to bring back so that `id` is live and below live decks, `id` first, with the
 * parent each one gets: its own if that is live or known to the file, otherwise the file's.
 * `local` needs the decks of the file and the parents of the deleted ones.
 */
export function decksToRevive(
  id: Id | null,
  local: ReadonlyMap<Id, DeckState>,
  file: ReadonlyMap<Id, Pick<DeckRef, 'parentId'>>,
): { id: Id; parentId: Id | null }[] {
  const out: { id: Id; parentId: Id | null }[] = [];
  const seen = new Set<Id>();
  for (let cur = id; cur !== null && !seen.has(cur);) {
    seen.add(cur);
    const deck = local.get(cur);
    const inFile = file.get(cur);
    if (!inFile || !deck || deck.deletedAt === null) break;
    const own = deck.parentId;
    const known = own === null || file.has(own) || local.get(own)?.deletedAt === null;
    // decks nested the other way round than in the file must not end up inside each other
    const parentId =
      [...(known ? [own] : []), inFile.parentId].find((p) => p === null || !seen.has(p)) ?? null;
    out.push({ id: cur, parentId });
    cur = parentId;
  }
  return out;
}

/**
 * The deleted decks above the new decks of a file. They come back in any case (without their
 * notes), otherwise a new deck would end up at the top level.
 */
export function parentsToRevive(
  file: readonly DeckRef[],
  local: ReadonlyMap<Id, DeckState>,
): { id: Id; parentId: Id | null }[] {
  const byId = new Map(file.map((d) => [d.id, d]));
  const out = new Map<Id, { id: Id; parentId: Id | null }>();
  for (const d of file)
    if (!local.has(d.id)) for (const r of parentChain(d.parentId, local, byId)) out.set(r.id, r);
  return [...out.values()];
}

/** Like `decksToRevive`, but walks up through further new decks first. */
function parentChain(
  parentId: Id | null,
  local: ReadonlyMap<Id, DeckState>,
  file: ReadonlyMap<Id, DeckRef>,
): { id: Id; parentId: Id | null }[] {
  const seen = new Set<Id>();
  let cur = parentId;
  while (cur !== null && !local.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    cur = file.get(cur)?.parentId ?? null;
  }
  return decksToRevive(cur, local, file);
}

/** The decks with these ids and the parents of the deleted ones, as `decksToRevive` needs them. */
export async function loadDeckStates(
  ids: Iterable<Id>,
  w: Pick<ImportWriter, 'findDecks'>,
): Promise<Map<Id, Deck>> {
  const out = new Map((await w.findDecks([...new Set(ids)])).map((d) => [d.id, d]));
  const parents = [...out.values()].flatMap((d) =>
    d.deletedAt !== null && d.parentId !== null && !out.has(d.parentId) ? [d.parentId] : [],
  );
  for (const d of await w.findDecks([...new Set(parents)])) out.set(d.id, d);
  return out;
}

/** What an import would leave out because it was deleted here. */
export interface DeletedPreview {
  /** Notes of the file that stay away: deleted themselves, or new in a deleted deck. */
  notes: number;
  /** Names of the deleted decks these notes need, in the order of the file. */
  decks: string[];
  /** Cards of the deleted notes that have a learning state. */
  learned: number;
  /** Names of deleted decks that come back anyway, without their notes, to hold new decks. */
  parents: string[];
}

/** Counts what `applyImport` without `restore` would leave out. Reads only. */
export async function previewDeleted(
  file: { decks: readonly DeckRef[]; notes: readonly NoteRef[] },
  w: Pick<ImportWriter, 'findNotes' | 'findDecks' | 'listCardsByNotes'>,
): Promise<DeletedPreview> {
  const fileDecks = new Map(file.decks.map((d) => [d.id, d]));
  const local = await loadDeckStates([...fileDecks.keys()], w);
  const parents = new Set(parentsToRevive(file.decks, local).map((d) => d.id));
  const gone = new Map<Id, { deckId: Id; into: Id; at: string }>();
  const needed = new Set<Id>();
  let fresh = 0;
  const seen = new Set<Id>();
  for await (const { ref, hit } of matchNotes(file.notes, w)) {
    if (seen.has(ref.id)) continue;
    seen.add(ref.id);
    if (hit) {
      if (hit.deletedAt !== null && !gone.has(hit.id))
        gone.set(hit.id, { deckId: hit.deckId, into: ref.deckId, at: hit.deletedAt });
    } else if (!parents.has(ref.deckId) && (local.get(ref.deckId)?.deletedAt ?? null) !== null) {
      fresh++;
      needed.add(ref.deckId);
    }
  }
  const own = [...new Set([...gone.values()].map((n) => n.deckId))].filter((id) => !local.has(id));
  for (const d of await w.findDecks(own)) local.set(d.id, d);
  for (const n of gone.values()) needed.add(homeOf(n.deckId, n.into, local, fileDecks));
  const decks = new Set<Id>();
  for (const id of needed) for (const d of decksToRevive(id, local, fileDecks)) decks.add(d.id);
  let learned = 0;
  const ids = [...gone.keys()];
  for (let i = 0; i < ids.length; i += 500)
    for (const c of await w.listCardsByNotes(ids.slice(i, i + 500)))
      // cards that were gone before the note (another mode) do not come back with it
      if (c.schedule.reps > 0 && c.deletedAt === gone.get(c.noteId)?.at) learned++;
  const names = (set: ReadonlySet<Id>): string[] =>
    file.decks.flatMap((d) => (set.has(d.id) ? [local.get(d.id)?.name ?? d.name] : []));
  return { notes: gone.size + fresh, decks: names(decks), learned, parents: names(parents) };
}

/** Where a deleted note comes back: in its own deck if that is live or can be revived. */
export function homeOf(
  own: Id,
  fromFile: Id,
  local: ReadonlyMap<Id, DeckState>,
  file: ReadonlyMap<Id, unknown>,
): Id {
  const deck = local.get(own);
  return deck && (deck.deletedAt === null || file.has(own)) ? own : fromFile;
}
