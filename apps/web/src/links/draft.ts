import type { Id, KarteiStore } from '@kartei/core';
import { outgoingTarget } from './data';

/** A link in the editor: stored (has `id`) or not yet saved. */
export interface LinkDraft {
  /** Id of the stored link; undefined for new ones. */
  id?: Id;
  target: { noteId: Id } | { deckId: Id } | { tag: string };
  kind: string;
  note: string;
  /** Display text of the target, kept next to the draft so the list needs no lookups. */
  label: string;
}

/** Stored outgoing links of a note as drafts; links whose target was deleted are left out. */
export async function loadDrafts(
  store: KarteiStore,
  noteId: Id,
  untitled: string,
): Promise<LinkDraft[]> {
  const out: LinkDraft[] = [];
  const links = [...(await store.links.listFrom(noteId))].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  for (const link of links) {
    const target = await outgoingTarget(store, link);
    if (!target) continue;
    const draftTarget: LinkDraft['target'] =
      target.type === 'note'
        ? { noteId: target.noteId }
        : target.type === 'deck'
          ? { deckId: target.deckId }
          : { tag: target.tag };
    const label =
      target.type === 'note'
        ? (target.title ?? untitled)
        : target.type === 'deck'
          ? target.deckName
          : target.tag;
    out.push({ id: link.id, target: draftTarget, kind: link.kind, note: link.note ?? '', label });
  }
  return out;
}

/** Writes the editor's changes: new drafts are created, removed stored links soft-deleted. */
export async function applyLinkChanges(
  store: KarteiStore,
  fromNoteId: Id,
  drafts: readonly LinkDraft[],
  removedIds: readonly Id[],
  progress?: LinkProgress,
): Promise<void> {
  for (const id of removedIds) {
    await store.links.softDelete(id);
    progress?.removed?.(id);
  }
  for (const [index, draft] of drafts.entries()) {
    if (draft.id) continue;
    const note = draft.note.trim();
    const created = await store.links.create({
      fromNoteId,
      to: draft.target,
      kind: draft.kind,
      ...(note ? { note } : {}),
    });
    progress?.created?.(index, created.id);
  }
}

/** Reports finished writes so a caller can keep them when a later write fails. */
export interface LinkProgress {
  removed?: (id: Id) => void;
  created?: (index: number, id: Id) => void;
}
