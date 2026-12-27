import {
  buildDeckTree,
  descendantIds,
  type Card,
  type Deck,
  type Id,
  type ImportWriter,
  type IsoDateTime,
  type Note,
} from '@kartei/core';
import { v5 as uuidv5, version as uuidVersion } from 'uuid';
import type { ImportBundle, NoteImportMeta, NoteInput } from './bundle.js';
import { LERNPAKET_NAMESPACE } from './ids.js';
import { standsFor } from './marks.js';
import {
  compareReleases,
  deckPackages,
  installedRelease,
  packageKeys,
  rootsOf,
  type PackageInfo,
  type Release,
  type ReleaseRelation,
} from './release.js';
import { lostIn, matchNotes, type DeckRef, type NoteRef } from './replace.js';
import { loadDeckStates, parentsToRevive } from './restore.js';
import { stable } from './stable.js';

/*
 * Updating a deck with a newer version of its package (ADR 0037): every part of a record is
 * compared three ways, what the file said last time, what is here, and what the file says now.
 * The preview and `applyImport` share these rules.
 */

/** What happens to each group of notes. */
export interface UpdateChoices {
  created: 'take' | 'skip';
  /** Changed by the file only. What is kept is offered again next time. */
  changed: 'take' | 'keep';
  /** Changed on both sides. 'mine' is not asked again until the file changes once more. */
  conflicts: 'mine' | 'file';
  /** Notes of the package that the file does not have any more. */
  dropped: 'keep' | 'remove';
}

export const DEFAULT_UPDATE: UpdateChoices = {
  created: 'take',
  changed: 'take',
  conflicts: 'mine',
  dropped: 'keep',
};

/** For an older file: nothing changes unless the user wants it. */
export const KEEP_ALL: UpdateChoices = {
  created: 'skip',
  changed: 'keep',
  conflicts: 'mine',
  dropped: 'keep',
};

/** Parts of a note that are compared on their own. `content` is type and fields together. */
export const NOTE_PARTS = ['content', 'tags', 'tier', 'sources', 'extra', 'license'] as const;
export type NotePart = (typeof NOTE_PARTS)[number];
export type NoteBase = Partial<Record<NotePart, string>>;

const DECK_PARTS = ['name', 'color', 'icon', 'description', 'overrides'] as const;

/** 48 bits: enough to tell two versions of one text apart, short enough for every note. */
const hash = (v: unknown): string => uuidv5(stable([v ?? null]), LERNPAKET_NAMESPACE).slice(0, 13);

/** The size of an image follows from its content id; the analysis of a file does not know it. */
function withoutImageSize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutImageSize);
  if (typeof v !== 'object' || v === null) return v;
  const entries = Object.entries(v);
  const image = Object.hasOwn(v, 'mediaId');
  return Object.fromEntries(
    entries
      .filter(([k]) => !image || (k !== 'width' && k !== 'height'))
      .map(([k, x]) => [k, withoutImageSize(x)]),
  );
}

type NoteContent = Pick<Note, 'type' | 'typeVersion' | 'fields' | 'tags' | 'tier' | 'sources'> & {
  license?: string | undefined;
  extra?: string | undefined;
};

export function noteHashes(n: NoteContent): Record<NotePart, string> {
  return {
    content: hash([n.type, n.typeVersion, withoutImageSize(n.fields)]),
    tags: hash(n.tags),
    tier: hash(n.tier),
    sources: hash(n.sources),
    extra: hash(n.extra ?? ''),
    license: hash(n.license ?? ''),
  };
}

export function importMeta(n: object): NoteImportMeta | undefined {
  const m = (n as { import?: unknown }).import;
  return m && typeof m === 'object' ? m : undefined;
}

/**
 * When the note was last edited. Deleting overwrites `updatedAt`, `updatedBeforeDelete` keeps it.
 * Undefined if that is unknown: deleted by an older version, or edited on another device after
 * the deletion. Then the local content stays, and the report says so.
 */
export function lastEdit(n: Note): IsoDateTime | undefined {
  if (n.deletedAt === null) return n.updatedAt;
  return n.updatedAt === n.deletedAt ? n.updatedBeforeDelete : undefined;
}

/** Made from an id text of a file; the app itself never makes such ids. */
const isDerivedId = (id: Id): boolean => uuidVersion(id) === 5;

/** Imported from a `.lernpaket` for sure: rows of a CSV and Anki notes have derived ids as well. */
export const isFromFile = (n: Note): boolean => {
  const meta = importMeta(n);
  return (
    isDerivedId(n.id) &&
    meta?.origin === undefined &&
    meta?.ankiModified === undefined &&
    !n.externalId?.startsWith('csv:')
  );
};

/** A note imported before ADR 0037 that was surely not written since: like in its file. */
function untouched(local: Note, file: NoteInput | undefined, cards: readonly Card[]): boolean {
  const edited = lastEdit(local);
  // A note made here and coming back from someone else was never like a file.
  if (edited === undefined || !isFromFile(local)) return false;
  // The import makes the first card right after the note, an edit comes later.
  const firstCard = cards.map((c) => c.createdAt).sort()[0];
  return (
    edited === local.createdAt ||
    edited === file?.updatedAt ||
    (firstCard !== undefined && edited <= firstCard)
  );
}

/** Whether the user worked on a note of the package. `maybe`: imported before the app remembered. */
function editedHere(local: Note, cards: readonly Card[]): 'yes' | 'maybe' | 'no' {
  const base = importMeta(local)?.base;
  const mine = noteHashes(local);
  if (local.annotation?.trim()) return 'yes';
  if (NOTE_PARTS.some((p) => base?.[p] !== undefined && base[p] !== mine[p])) return 'yes';
  const unknown = NOTE_PARTS.some((p) => base?.[p] === undefined);
  return unknown && isFromFile(local) && !untouched(local, undefined, cards) ? 'maybe' : 'no';
}

/** Ids of the cards a local note has with the content of the file; null if unknown. */
export type CardsWith = (noteId: Id, file: NoteInput) => ReadonlySet<Id> | null;

const isLearned = (c: Card): boolean => c.deletedAt === null && c.schedule.reps > 0;

export interface NoteComparison {
  /** Changed by the file, not here. */
  changed: NotePart[];
  /** Changed on both sides, or here and nobody knows by whom (`unsure`). */
  conflicts: NotePart[];
  /** The note was imported before the app remembered what the file said. */
  unsure: boolean;
  /** Cards with a learning state that the content of the file does not have any more. */
  lost: number;
}

/**
 * `cards`: those of the local note. If the note is in conflict anyway, new content that would cost
 * learned cards is part of it, so keeping the own version never loses a learning state.
 */
export function compareNote(
  local: Note,
  file: NoteInput,
  cards: readonly Card[],
  cardsWith?: CardsWith,
): NoteComparison {
  const base = importMeta(local)?.base;
  const [mine, theirs] = [noteHashes(local), noteHashes(file)];
  const out: NoteComparison = { changed: [], conflicts: [], unsure: false, lost: 0 };
  const differing = NOTE_PARTS.filter((p) => mine[p] !== theirs[p]);
  const clean = differing.some((p) => base?.[p] === undefined) && untouched(local, file, cards);
  for (const p of differing) {
    const last = base?.[p] ?? (clean ? mine[p] : undefined);
    if (last === mine[p]) out.changed.push(p);
    else if (last !== theirs[p]) {
      out.conflicts.push(p);
      if (last === undefined) out.unsure = true;
    }
  }
  if (![...out.changed, ...out.conflicts].includes('content')) return out;
  const learned = cards.filter(isLearned);
  const wanted = learned.length > 0 ? cardsWith?.(local.id, file) : undefined;
  if (wanted) out.lost = learned.filter((c) => !wanted.has(c.id)).length;
  if (out.lost > 0 && out.conflicts.length > 0 && out.changed.includes('content')) {
    out.changed = out.changed.filter((p) => p !== 'content');
    out.conflicts.unshift('content');
  }
  return out;
}

export interface NoteUpdate {
  take: ReadonlySet<NotePart>;
  /** What the file says now, except for parts that are offered again next time. */
  base: NoteBase;
}

/** Which parts of an existing note the chosen rules take from the file. */
export function planNoteUpdate(
  local: Note,
  file: NoteInput,
  cmp: NoteComparison,
  choices: UpdateChoices,
): NoteUpdate {
  const take = new Set<NotePart>();
  const inConflict = cmp.conflicts.length > 0;
  if (inConflict && choices.conflicts === 'file')
    for (const p of [...cmp.changed, ...cmp.conflicts]) take.add(p);
  else if (choices.changed === 'take') for (const p of cmp.changed) take.add(p);
  const base: NoteBase = noteHashes(file);
  const old = importMeta(local)?.base;
  const mine = noteHashes(local);
  for (const p of cmp.changed) if (!take.has(p)) base[p] = old?.[p] ?? mine[p];
  // Declined altogether (an older file): what the last file said stays the measure. Otherwise a
  // text changed back to an old wording would no longer count as an own change.
  if (choices.changed === 'keep')
    for (const p of NOTE_PARTS)
      if (!take.has(p) && !cmp.changed.includes(p)) {
        if (old?.[p] === undefined) delete base[p];
        else base[p] = old[p];
      }
  return { take, base };
}

/** `local` with the given parts of the file. */
export function mergedContent(
  local: Note,
  file: NoteInput,
  take: ReadonlySet<NotePart>,
): NoteContent {
  const from = (p: NotePart): NoteContent => (take.has(p) ? file : local);
  const { type, typeVersion, fields } = from('content');
  return {
    type,
    typeVersion,
    fields,
    tags: from('tags').tags,
    tier: from('tier').tier,
    sources: from('sources').sources,
    extra: from('extra').extra,
    license: from('license').license,
  };
}

const partsOf = (d: Deck): Record<string, string> =>
  Object.fromEntries(DECK_PARTS.map((p) => [p, hash(d[p])]));

const baseOf = (x: object): unknown => importMeta(x)?.base;

/** The deck with a note of what the file says about it, so the next update can compare. */
export function markDeck(deck: Deck, file: Deck): Deck {
  const { deck: _old, ...meta } = importMeta(deck) ?? {};
  void _old;
  const from = importMeta(file)?.deck;
  return {
    ...deck,
    import: { ...meta, ...(from !== undefined ? { deck: from } : {}), base: partsOf(file) },
  };
}

/** Did the file change this after the last edit here? Files without own times never say so. */
const statedNewer = (file: Stored, ex: Stored): boolean =>
  file.updatedAt !== file.createdAt && file.updatedAt > ex.updatedAt;

/**
 * Name, look and settings: what was changed here stays, the rest follows the file. A deck that only
 * stands for the one in the file keeps its own, unless this package (`key`) made it.
 */
export function mergeDeck(ex: Deck, file: Deck, t: IsoDateTime, key: Id | undefined): Deck {
  const { deck: from } = importMeta(file) ?? {};
  const owner = importMeta(ex)?.package;
  if (from !== undefined && (owner === undefined || owner !== key)) {
    if (owner !== undefined || importMeta(ex)?.deck === from) return ex;
    return { ...ex, import: { ...importMeta(ex), deck: from } };
  }
  const [mine, theirs] = [partsOf(ex), partsOf(file)];
  const base = (baseOf(ex) ?? {}) as Record<string, string | undefined>;
  // An own deck the package was laid onto was never like the file.
  const untouchedDeck =
    isDerivedId(ex.id) && (ex.updatedAt === ex.createdAt || statedNewer(file, ex));
  let next: Record<string, unknown> = ex;
  for (const p of DECK_PARTS) {
    if (mine[p] === theirs[p]) continue;
    const last = base[p] ?? (untouchedDeck ? mine[p] : undefined);
    if (last !== mine[p]) continue;
    const { [p]: _old, ...rest } = next;
    void _old;
    next = file[p] === undefined ? rest : { ...rest, [p]: file[p] };
  }
  const marked = markDeck({ ...(next as Deck), ...(next === ex ? {} : { updatedAt: t }) }, file);
  return stable(marked) === stable(ex) ? ex : marked;
}

type Stored = { id: Id; createdAt: IsoDateTime; updatedAt: IsoDateTime };

function recordHash(x: Stored): string {
  const { createdAt, updatedAt, deletedAt, ...rest } = x as Stored & Record<string, unknown>;
  void createdAt;
  void updatedAt;
  void deletedAt;
  delete rest['import'];
  return hash(rest);
}

/** Like `markDeck` for a record that is compared as a whole (source, glossary entry, link …). */
export const markRecord = <T extends Stored>(x: T): T => ({
  ...x,
  import: { ...importMeta(x), base: recordHash(x) },
});

/** `take`: only the file changed it. `mark`: same content, the comparison basis is missing. */
export function compareRecord(ex: Stored, file: Stored): 'take' | 'keep' | 'mark' {
  const [mine, theirs, base] = [recordHash(ex), recordHash(file), baseOf(ex)];
  if (mine === theirs) return base === theirs ? 'keep' : 'mark';
  if (base !== undefined) return base === mine ? 'take' : 'keep';
  // Imported before ADR 0037. Nobody asks about these records, so the later one counts.
  return ex.updatedAt === ex.createdAt || statedNewer(file, ex) ? 'take' : 'keep';
}

/** The live decks of a package with everything below them; there notes can have been dropped. */
export function packageScope(fileDecks: readonly DeckRef[], live: readonly Deck[]): Id[] {
  const tree = buildDeckTree(live);
  const here = new Set(live.map((d) => d.id));
  return [...new Set(fileDecks.flatMap((d) => (here.has(d.id) ? descendantIds(tree, d.id) : [])))];
}

/** Live notes that came from this package and are not in the file. `matched`: local note ids. */
export async function droppedNotes(
  file: {
    decks: readonly DeckRef[];
    package: PackageInfo;
    lostNotes?: ImportBundle['lostNotes'];
  },
  matched: ReadonlySet<Id>,
  scope: readonly Id[],
  w: Pick<ImportWriter, 'listNotesByDecks'>,
): Promise<Note[]> {
  const keys = packageKeys(file.package);
  const fileDecks = new Set(file.decks.map((d) => d.id));
  const isLost = lostIn(file.lostNotes);
  return (await w.listNotesByDecks(scope)).filter((n) => {
    if (matched.has(n.id) || isLost(n)) return false;
    const meta = importMeta(n);
    if (meta?.package !== undefined) return keys.has(meta.package);
    // Imported before notes were marked. Own notes never have a derived id, CSV rows do.
    return isFromFile(n) && fileDecks.has(n.deckId);
  });
}

/** Where the live notes of a file are: deck of the file to local deck, with their number. */
export type NoteHomes = ReadonlyMap<Id, ReadonlyMap<Id, number>>;

export async function noteHomes(
  notes: readonly NoteRef[],
  w: Pick<ImportWriter, 'findNotes'>,
): Promise<NoteHomes> {
  const out = new Map<Id, Map<Id, number>>();
  for await (const { ref, hit } of matchNotes(notes, w)) {
    if (!hit || hit.deletedAt !== null) continue;
    const homes = out.get(ref.deckId) ?? new Map<Id, number>();
    homes.set(hit.deckId, (homes.get(hit.deckId) ?? 0) + 1);
    out.set(ref.deckId, homes);
  }
  return out;
}

/** The live decks that remember the latest import of the package. */
function latestRoots(info: PackageInfo, live: readonly Deck[]): Deck[] {
  const keys = packageKeys(info);
  const imported = (d: Deck): string =>
    Object.entries(deckPackages(d))
      .flatMap(([k, r]) => (keys.has(k) ? [r.importedAt] : []))
      .sort()
      .at(-1) ?? '';
  const latest = live.map(imported).sort().at(-1) ?? '';
  return latest === '' ? [] : live.filter((d) => imported(d) === latest);
}

/**
 * Where the package lives here if that is not where the file has it: it was laid onto another deck
 * (ADR 0027), or its decks were moved. Maps the decks of the file onto the local ones; null if the
 * file fits as it is. `fileDecks`: parents before children.
 */
export function followPackage(
  fileDecks: readonly DeckRef[],
  info: PackageInfo,
  live: readonly Deck[],
  homes: NoteHomes,
): Map<Id, Id> | null {
  const byId = new Map(live.map((d) => [d.id, d]));
  const inFile = new Set(fileDecks.map((d) => d.id));
  const map = new Map<Id, Id>();
  const used = new Set<Id>();
  const put = (from: Id, to: Id): void => {
    map.set(from, to);
    used.add(to);
  };

  // 1. What the last import noted: which deck stands for which deck of the file.
  const tops = latestRoots(info, live);
  const [top] = tops;
  if (top) {
    const tree = buildDeckTree(live);
    const below = new Set(tops.flatMap((d) => descendantIds(tree, d.id)));
    for (const d of live) {
      const from = below.has(d.id) ? importMeta(d)?.deck : undefined;
      if (from !== undefined && inFile.has(from) && !map.has(from)) put(from, d.id);
    }
    // The import left these where they are; notes moved elsewhere were moved by the user.
    for (const d of fileDecks) if (below.has(d.id) && !map.has(d.id)) put(d.id, d.id);
    const roots = rootsOf(fileDecks);
    const root = roots.length === 1 ? roots[0] : undefined;
    if (root && !map.has(root.id) && !inFile.has(top.id)) put(root.id, top.id);
  }

  // 2. Where the notes are, if none is left in the deck itself. The most notes win a deck.
  const moved = fileDecks
    .flatMap((d) => {
      const at = homes.get(d.id);
      if (map.has(d.id) || !at || (byId.has(d.id) && at.has(d.id))) return [];
      const [only, ...others] = at;
      if (!only || others.length > 0 || inFile.has(only[0]) || !byId.has(only[0])) return [];
      const [to, count] = only;
      return [{ from: d.id, to, count, named: byId.get(to)?.name === d.name }];
    })
    .sort((a, b) => Number(b.named) - Number(a.named) || b.count - a.count);
  for (const m of moved) if (!used.has(m.to)) put(m.from, m.to);

  // 3. A deck above others is where those are. Children come first here.
  for (const d of [...fileDecks].reverse()) {
    if (map.has(d.id) || homes.get(d.id)?.has(d.id)) continue;
    const kids = fileDecks.filter((k) => k.parentId === d.id);
    const parentOf = (id: Id): Id | null | undefined => byId.get(map.get(id) ?? id)?.parentId;
    const here = kids.filter((k) => byId.has(map.get(k.id) ?? k.id));
    // empty decks may have been left behind, decks with notes were not
    const inPlace = (k: DeckRef): boolean =>
      parentOf(k.id) === d.id && (map.get(k.id) ?? k.id) === k.id;
    if (here.some((k) => inPlace(k) && homes.get(k.id)?.has(k.id))) continue;
    const relocated = new Set(
      kids.filter((k) => (map.get(k.id) ?? k.id) !== k.id).map((k) => parentOf(k.id)),
    );
    const parents = relocated.size > 0 ? relocated : new Set(here.map((k) => parentOf(k.id)));
    const [parent] = parents;
    // a single deck that was moved away alone says nothing about the one above it
    const sure =
      relocated.size > 0 || (!byId.has(d.id) && here.length >= 2 && here.length * 2 > kids.length);
    if (!sure || parents.size !== 1 || !parent) continue;
    if (byId.has(parent) && !inFile.has(parent) && !used.has(parent)) put(d.id, parent);
  }
  if ([...map].every(([from, to]) => from === to)) return null;

  // 4. The rest by name below its parent, as when replacing a deck.
  for (const d of fileDecks) {
    if (map.has(d.id)) continue;
    const parent = map.get(d.parentId ?? '');
    const same =
      byId.has(d.id) || parent === undefined
        ? undefined
        : live.find(
            (x) =>
              x.parentId === parent && x.name === d.name && !used.has(x.id) && !inFile.has(x.id),
          )?.id;
    put(d.id, same ?? d.id);
  }
  return map;
}

/** `followPackage` with the notes looked up. */
export async function locatePackage(
  file: { decks: readonly DeckRef[]; notes: readonly NoteRef[]; package: PackageInfo },
  live: readonly Deck[],
  w: Pick<ImportWriter, 'findNotes'>,
): Promise<Map<Id, Id> | null> {
  return followPackage(file.decks, file.package, live, await noteHomes(file.notes, w));
}

/** Decks and the deck ids of notes, laid onto the decks of `followPackage`. */
export function relocate<
  D extends DeckRef,
  N extends { deckId: Id },
  F extends { decks: readonly D[]; notes: readonly N[] },
>(file: F, map: ReadonlyMap<Id, Id> | null): F {
  if (!map) return file;
  const to = (id: Id): Id => map.get(id) ?? id;
  return {
    ...file,
    decks: file.decks.map((d) => ({
      ...d,
      id: to(d.id),
      parentId: d.parentId === null ? null : to(d.parentId),
    })),
    notes: file.notes.map((n) => ({ ...n, deckId: to(n.deckId) })),
  };
}

/** `relocate` for a whole bundle. */
export function relocateBundle(
  bundle: ImportBundle,
  map: ReadonlyMap<Id, Id> | null,
): ImportBundle {
  if (!map) return bundle;
  const to = (id: Id): Id => map.get(id) ?? id;
  const { decks } = relocate(
    { decks: bundle.decks.map((d) => ({ ...standsFor(d, to(d.id)), id: d.id })), notes: [] },
    map,
  );
  return {
    ...bundle,
    decks,
    notes: bundle.notes.map((n) => ({ ...n, note: { ...n.note, deckId: to(n.note.deckId) } })),
    ...(bundle.links
      ? {
          links: bundle.links.map((l) =>
            l.to.deckId === undefined ? l : { ...l, to: { ...l.to, deckId: to(l.to.deckId) } },
          ),
        }
      : {}),
    ...(bundle.package
      ? { package: { ...bundle.package, markDecks: bundle.package.markDecks.map(to) } }
      : {}),
  };
}

/** A note of the file as the preview needs it: with its content. */
export type NoteOffer = NoteRef & { note: NoteInput };

export interface ChangedNote {
  local: Note;
  file: NoteInput;
  comparison: NoteComparison;
}

/** What importing the file as an update would do. Holds note content: never store or log it. */
export interface UpdatePreview {
  /** Something of the package is here already; otherwise there is nothing to compare. */
  known: boolean;
  file: Release;
  /** Null if the version that is here is unknown. */
  here: Release | null;
  relation: ReleaseRelation;
  created: NoteInput[];
  changed: ChangedNote[];
  conflicts: ChangedNote[];
  /** With the number of cards that have a learning state, and whether the user worked on it. */
  dropped: { note: Note; learned: number; edited: 'yes' | 'maybe' | 'no' }[];
  unchanged: number;
}

/**
 * Compares a file with what is here. Reads only. `file` is already laid onto the local decks
 * (`followPackage`), `live` are the live decks. Notes deleted here are left to `previewDeleted`.
 */
export async function previewUpdate(
  file: {
    decks: readonly DeckRef[];
    notes: readonly NoteOffer[];
    package: PackageInfo;
    lostNotes?: ImportBundle['lostNotes'];
  },
  live: readonly Deck[],
  w: Pick<ImportWriter, 'findNotes' | 'findDecks' | 'listCardsByNotes' | 'listNotesByDecks'>,
  cardsWith?: CardsWith,
): Promise<UpdatePreview> {
  const states = await loadDeckStates(
    file.decks.map((d) => d.id),
    w,
  );
  const revived = new Set(parentsToRevive(file.decks, states).map((d) => d.id));
  const created: NoteInput[] = [];
  const hits: { local: Note; file: NoteInput }[] = [];
  const matched = new Set<Id>();
  const seen = new Set<Id>();
  for await (const { ref, hit } of matchNotes(file.notes, w)) {
    if (seen.has(ref.id)) continue;
    seen.add(ref.id);
    const { note } = ref as NoteOffer;
    if (hit) {
      if (hit.deletedAt === null && !matched.has(hit.id)) hits.push({ local: hit, file: note });
      matched.add(hit.id);
    } else if (revived.has(ref.deckId) || (states.get(ref.deckId)?.deletedAt ?? null) === null)
      created.push(note);
  }
  const cards = new Map<Id, Card[]>();
  const load = async (all: readonly Id[]): Promise<void> => {
    const ids = all.filter((id) => !cards.has(id));
    for (let i = 0; i < ids.length; i += 500)
      for (const c of await w.listCardsByNotes(ids.slice(i, i + 500)))
        cards.set(c.noteId, [...(cards.get(c.noteId) ?? []), c]);
  };
  await load(
    hits.flatMap(({ local }) => {
      const base = importMeta(local)?.base;
      // the cards tell whether an unmarked note was edited, as in `applyImport`
      return NOTE_PARTS.some((p) => base?.[p] === undefined) ? [local.id] : [];
    }),
  );
  const compare = ({ local, file: note }: (typeof hits)[number]): NoteComparison =>
    compareNote(local, note, cards.get(local.id) ?? [], cardsWith);
  // new content may cost learned cards
  await load(
    hits.flatMap((h) => {
      const { changed: c, conflicts: d } = compare(h);
      return [...c, ...d].includes('content') ? [h.local.id] : [];
    }),
  );
  const changed: ChangedNote[] = [];
  const conflicts: ChangedNote[] = [];
  for (const h of hits) {
    const comparison = compare(h);
    if (comparison.conflicts.length > 0) conflicts.push({ ...h, comparison });
    else if (comparison.changed.length > 0) changed.push({ ...h, comparison });
  }
  const dropped = await droppedNotes(file, matched, packageScope(file.decks, live), w);
  await load(dropped.map((n) => n.id));
  const installed = installedRelease(file.package, live);
  const here = installed === 'unmarked' ? null : installed;
  return {
    known: installed !== null || hits.length > 0,
    file: file.package,
    here,
    relation: here ? compareReleases(file.package, here) : 'unknown',
    created,
    changed,
    conflicts,
    dropped: dropped.map((note) => ({
      note,
      learned: (cards.get(note.id) ?? []).filter(isLearned).length,
      edited: editedHere(note, cards.get(note.id) ?? []),
    })),
    unchanged: hits.length - changed.length - conflicts.length,
  };
}
