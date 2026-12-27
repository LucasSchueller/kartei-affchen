import type { Card, Deck, Id, KarteiStore, LogCursor, Note, ReviewLog } from '@kartei/core';
import type { ExportSource } from './types.js';

export type AnkiExportStore = Pick<KarteiStore, 'exportReader' | 'media'>;

const PAGE = 500;

/** The chosen decks with all their sub-decks; all decks without a choice. */
function chosenDecks(decks: readonly Deck[], deckIds: readonly Id[] | undefined): Set<Id> {
  if (deckIds === undefined) return new Set(decks.map((d) => d.id));
  const out = new Set<Id>(deckIds);
  for (let grown = true; grown;) {
    grown = false;
    for (const d of decks) {
      if (d.parentId !== null && out.has(d.parentId) && !out.has(d.id)) {
        out.add(d.id);
        grown = true;
      }
    }
  }
  return out;
}

export async function readExportSource(
  store: AnkiExportStore,
  o: { deckIds?: readonly Id[] | undefined; includeProgress: boolean; signal?: AbortSignal },
): Promise<ExportSource> {
  const r = store.exportReader;
  const decks = (await r.listDecks()).filter((d) => d.deletedAt === null);
  const chosen = chosenDecks(decks, o.deckIds);
  const notes: Note[] = [];
  for (let after: Id | null = null; ;) {
    const page: Note[] = await r.pageNotes(after, PAGE);
    o.signal?.throwIfAborted();
    notes.push(...page.filter((n) => n.deletedAt === null && chosen.has(n.deckId)));
    if (page.length < PAGE) break;
    after = (page[page.length - 1] as Note).id;
  }
  const cardsByNote = new Map<Id, Card[]>();
  const cardIds = new Set<Id>();
  for (let i = 0; i < notes.length; i += PAGE) {
    for (const c of await r.listCardsByNotes(notes.slice(i, i + PAGE).map((n) => n.id))) {
      if (c.deletedAt !== null) continue;
      cardIds.add(c.id);
      cardsByNote.set(c.noteId, [...(cardsByNote.get(c.noteId) ?? []), c]);
    }
    o.signal?.throwIfAborted();
  }
  const logsByCard = new Map<Id, ReviewLog[]>();
  if (o.includeProgress) {
    for (let after: LogCursor | null = null; ;) {
      const page: ReviewLog[] = await r.pageLogs(after, PAGE);
      o.signal?.throwIfAborted();
      for (const l of page) {
        if (!cardIds.has(l.cardId)) continue;
        const list = logsByCard.get(l.cardId);
        if (list) list.push(l);
        else logsByCard.set(l.cardId, [l]);
      }
      if (page.length < PAGE) break;
      const last = page[page.length - 1] as ReviewLog;
      after = { at: last.at, id: last.id };
    }
  }
  const sources = (await r.listSources()).filter((s) => s.deletedAt === null);
  const media = new Map((await r.listMedia()).map((m) => [m.id.toLowerCase(), m]));
  return {
    decks,
    notes,
    cardsByNote,
    logsByCard,
    sources,
    media,
    async getMedia(id) {
      const blob = await store.media.getBlob(media.get(id.toLowerCase())?.id ?? id);
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    },
  };
}

const MEDIA_REF = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** How much of the export carries a `license` field (Konzept 4.12: warn before sharing). */
export function countLicensed(source: ExportSource): {
  notes: number;
  sources: number;
  media: number;
} {
  const sourceIds = new Set<Id>();
  const mediaIds = new Set<string>();
  let notes = 0;
  for (const n of source.notes) {
    if (n.license?.trim()) notes++;
    for (const s of n.sources) sourceIds.add(s.sourceId);
    const text = JSON.stringify([n.fields, n.extra, n.annotation]);
    for (const m of text.matchAll(MEDIA_REF)) mediaIds.add(m[0].toLowerCase());
  }
  return {
    notes,
    sources: source.sources.filter((s) => sourceIds.has(s.id) && s.license?.trim()).length,
    media: [...mediaIds].filter((id) => source.media.get(id)?.license?.trim()).length,
  };
}
