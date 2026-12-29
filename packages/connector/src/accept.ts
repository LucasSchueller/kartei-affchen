import {
  canEdit,
  generateCardsChecked,
  parseFields,
  type CardTypeRegistry,
} from '@kartei/card-types';
import { type Id, type KarteiStore, type Source, type SourceRef } from '@kartei/core';
import {
  findSibling,
  type ProposalNote,
  type ProposalPayload,
  type ProposalSource,
} from './proposal.js';

export type AcceptStore = Pick<KarteiStore, 'decks' | 'notes' | 'sources' | 'importWriter'>;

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
    const { refs: sources, renamed } = await citedSources(store, payload, note);
    const fields = parseFields(def, recite(note.fields, renamed), note.typeVersion);
    await store.notes.create(
      {
        id: note.id,
        deckId,
        type: note.type,
        typeVersion: def.version,
        fields: fields as Record<string, unknown>,
        tags: note.tags,
        tier: note.tier,
        sources,
        ...(note.extra ? { extra: recite(note.extra, renamed) } : {}),
      },
      generateCardsChecked(def, fields),
    );
    added += 1;
  }
  return { deckId, added, skipped, deleted };
}

/**
 * Same work: same abbreviation, title and edition, whatever else is stored about it. The number
 * `createSource` adds to a taken abbreviation does not make it another work.
 */
function isSameWork(known: Source, wanted: ProposalSource): boolean {
  const same = (a = '', b = '') => a.trim().toLowerCase() === b.trim().toLowerCase();
  return (
    (same(known.short, wanted.short) || same(known.short.replace(/-\d+$/, ''), wanted.short)) &&
    same(known.title, wanted.title) &&
    same(known.edition, wanted.edition)
  );
}

/** Citations of a note. A work is created once; one the person has already is used as it is. */
async function citedSources(
  store: AcceptStore,
  payload: ProposalPayload,
  note: ProposalNote,
): Promise<{ refs: SourceRef[]; renamed: ReadonlyMap<string, string> }> {
  const refs: SourceRef[] = [];
  const renamed = new Map<string, string>();
  for (const ref of note.sources ?? []) {
    const wanted = payload.sources?.find((s) => s.id === ref.sourceId);
    if (!wanted) continue;
    const list = await store.sources.list();
    const known = list.find((s) => s.id === wanted.id) ?? list.find((s) => isSameWork(s, wanted));
    const work = known ?? (await createSource(store, list, wanted));
    refs.push({ ...ref, sourceId: work.id });
    if (work.short !== wanted.short) renamed.set(wanted.short, work.short);
  }
  return { refs, renamed };
}

/** Citations in texts like `[BIO 12]` follow a work that is stored under another abbreviation. */
function recite<T>(value: T, renamed: ReadonlyMap<string, string>): T {
  if (renamed.size === 0) return value;
  const change = (v: unknown): unknown => {
    if (typeof v === 'string') {
      return v.replace(/\[([^\s[\]]+)(?= \d)/g, (all, short: string) => {
        const now = renamed.get(short);
        return now === undefined ? all : `[${now}`;
      });
    }
    if (Array.isArray(v)) return v.map(change);
    if (typeof v !== 'object' || v === null) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, change(x)]));
  };
  return change(value) as T;
}

async function createSource(
  store: AcceptStore,
  list: readonly Source[],
  { id, short: wantedShort, ...work }: ProposalSource,
): Promise<Source> {
  // The abbreviation also resolves citations in texts, so another work must never get it too.
  const used = new Set(list.map((s) => s.short));
  let short = wantedShort;
  for (let n = 2; used.has(short); n += 1) short = `${wantedShort}-${String(n)}`;
  const taken = (await store.importWriter.findSources([id])).length > 0;
  return store.sources.create({
    ...(taken ? {} : { id }),
    short,
    ...work,
  });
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
