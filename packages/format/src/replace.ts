import {
  buildDeckTree,
  descendantIds,
  type Deck,
  type Id,
  type ImportWriter,
  type Note,
  type Preset,
} from '@kartei/core';
import { v5 as uuidv5 } from 'uuid';
import type { BundleNote, ImportBundle } from './bundle.js';
import { standsFor } from './marks.js';
import { withInheritedSettings } from './share.js';
import { stable } from './stable.js';

/*
 * "Replace a deck" (ADR 0027): the decks of a file are laid onto a chosen local deck, so that
 * `applyImport` can make its subtree look like the file.
 */

/** What the planning needs to know about a deck of the file. */
export type DeckRef = Pick<Deck, 'id' | 'parentId' | 'name'>;

/** What the preview needs to know about a note of the file. Ids only, no content. */
export interface NoteRef {
  id: Id;
  deckId: Id;
  externalId?: string;
  partOf?: Id;
}

/** Option of `applyImport`: which decks take over the file, and where the rest is removed. */
export interface ReplaceScope {
  /** Local decks that belong to the replacement; their notes are moved here or brought back. */
  deckIds: ReadonlySet<Id>;
  /** The chosen deck and its sub-decks before the import: notes missing in the file are removed. */
  subtree: readonly Id[];
  /**
   * Name, look and study settings of decks that exist already: 'keep' (default) leaves them and
   * their presets alone, 'file' takes what the file states. What it leaves out always stays.
   */
  settings?: ReplaceSettings;
}

export type ReplaceSettings = 'keep' | 'file';

export interface ReplacePlan extends ReplaceScope {
  /** Deck of the file to local deck. Decks outside of the replacement are missing. */
  deckMap: ReadonlyMap<Id, Id>;
}

/**
 * Lays the decks of the file onto the live deck `targetId`; null if it does not exist (any more).
 *
 * - The file holds the deck itself: it and its sub-decks replace it, other decks of the file are
 *   imported as usual.
 * - The file has one root deck: that one becomes the target.
 * - The file has several root decks: all of them become sub-decks of the target.
 *
 * Sub-decks are recognised by id, then by name below the same parent. A deck of the file that
 * exists elsewhere in the collection stays untouched, the target gets its own copy.
 * `fileDecks`: parents before children.
 */
export function planReplace(
  fileDecks: readonly DeckRef[],
  localDecks: readonly Deck[],
  targetId: Id,
): ReplacePlan | null {
  const local = new Map(localDecks.map((d) => [d.id, d]));
  if (!local.has(targetId)) return null;
  const subtree = descendantIds(buildDeckTree(localDecks), targetId);
  const inside = new Set(subtree);
  const inFile = new Set(fileDecks.map((d) => d.id));
  const isRoot = (d: DeckRef): boolean => d.parentId === null || !inFile.has(d.parentId);
  const roots = fileDecks.filter(isRoot);

  const deckMap = new Map<Id, Id>();
  if (inFile.has(targetId)) deckMap.set(targetId, targetId);
  else if (roots.length === 1) deckMap.set((roots[0] as DeckRef).id, targetId);
  const allBelow = deckMap.size === 0;
  const used = new Set<Id>([targetId]);

  for (const d of fileDecks) {
    if (deckMap.has(d.id)) continue;
    const parent = isRoot(d) ? (allBelow ? targetId : undefined) : deckMap.get(d.parentId as Id);
    if (parent === undefined) continue;
    let id: Id | undefined;
    if (inside.has(d.id) && !used.has(d.id)) id = d.id;
    id ??= localDecks.find(
      (x) => x.parentId === parent && x.name === d.name && !used.has(x.id) && !inFile.has(x.id),
    )?.id;
    if (id === undefined) {
      id = d.id;
      while (used.has(id) || (local.has(id) && !inside.has(id))) id = uuidv5(id, targetId);
    }
    used.add(id);
    deckMap.set(d.id, id);
  }
  return { deckMap, deckIds: new Set([targetId, ...deckMap.values()]), subtree };
}

/** The same study settings, whatever the preset is called. */
const sameSettings = (a: Preset, b: Preset): boolean => stable(a.settings) === stable(b.settings);

/**
 * The bundle with its decks laid onto the local ones. If the file changes a preset that decks
 * outside of the replacement use as well, the replaced decks get a copy of their own.
 */
export function remapBundle(
  bundle: ImportBundle,
  plan: ReplacePlan,
  local: LocalSetup,
  targetId: Id,
): ImportBundle {
  const live = new Set(local.decks.map((d) => d.id));
  const targetName = local.decks.find((d) => d.id === targetId)?.name ?? '';
  const localPresets = new Map(local.presets.map((p) => [p.id, p]));
  const usedElsewhere = new Set(
    local.decks.filter((d) => !plan.deckIds.has(d.id)).map((d) => d.presetId),
  );
  if (local.defaultPresetId !== null) usedElsewhere.add(local.defaultPresetId);
  const copies = new Map<Id, Preset>();
  if (plan.settings === 'file')
    for (const p of bundle.presets) {
      const mine = localPresets.get(p.id);
      if (mine && usedElsewhere.has(p.id) && !sameSettings(p, mine))
        copies.set(p.id, {
          ...p,
          id: uuidv5(p.id, targetId),
          name: `${p.name} (${targetName})`,
        });
    }
  const to = (id: Id): Id => plan.deckMap.get(id) ?? id;
  const decks = bundle.decks.map((deck): Deck => {
    const id = plan.deckMap.get(deck.id);
    if (id === undefined) return deck;
    const d = bundle.package ? standsFor(deck, id) : deck;
    const presetId = copies.get(d.presetId ?? '')?.id ?? d.presetId;
    if (id === targetId) return { ...d, id, presetId };
    const parent = d.parentId === null ? undefined : plan.deckMap.get(d.parentId);
    return { ...d, id, presetId, parentId: parent ?? targetId };
  });
  // Decks that keep their settings do not need the presets of the file.
  const presetsFor = new Set<Id | null>(
    decks
      .filter((d) => plan.settings === 'file' || !plan.deckIds.has(d.id) || !live.has(d.id))
      .map((d) => d.presetId),
  );
  return {
    ...bundle,
    decks,
    presets: [...bundle.presets.filter((p) => !copies.has(p.id)), ...copies.values()].filter((p) =>
      presetsFor.has(p.id),
    ),
    notes: bundle.notes.map((n) => ({ ...n, note: { ...n.note, deckId: to(n.note.deckId) } })),
    ...(bundle.package
      ? { package: { ...bundle.package, markDecks: bundle.package.markDecks.map(to) } }
      : {}),
    ...(bundle.links
      ? {
          links: bundle.links.map((l) =>
            l.to.deckId === undefined ? l : { ...l, to: { ...l.to, deckId: to(l.to.deckId) } },
          ),
        }
      : {}),
  };
}

/** The part of the collection that decides about settings; live records only. */
export interface LocalSetup {
  decks: readonly Deck[];
  presets: readonly Preset[];
  defaultPresetId: Id | null;
}

/** What a deck of the file states about name, look and study settings. */
export function statedSettings(
  d: Deck,
): Partial<Pick<Deck, 'name' | 'color' | 'icon' | 'description' | 'presetId' | 'overrides'>> {
  return {
    name: d.name,
    ...(d.color !== undefined ? { color: d.color } : {}),
    ...(d.icon !== undefined ? { icon: d.icon } : {}),
    ...(d.description !== undefined ? { description: d.description } : {}),
    ...(d.presetId !== null ? { presetId: d.presetId } : {}),
    ...(d.overrides !== undefined && Object.keys(d.overrides).length > 0
      ? { overrides: d.overrides }
      : {}),
  };
}

export const DECK_DIFFERENCES = ['name', 'color', 'icon', 'description', 'study'] as const;
export type DeckDifference = (typeof DECK_DIFFERENCES)[number];

/**
 * Where the replaced decks that exist already are set up differently than in the file. Empty:
 * there is nothing to ask. `study` stands for the preset (also its content) and the overrides.
 */
export function deckDifferences(
  file: { decks: readonly Deck[]; presets: readonly Preset[] },
  local: LocalSetup,
  targetId: Id,
): DeckDifference[] {
  const plan = planReplace(file.decks, local.decks, targetId);
  if (!plan) return [];
  const decks = new Map(local.decks.map((d) => [d.id, d]));
  const presets = new Map(local.presets.map((p) => [p.id, p]));
  const filePresets = new Map(file.presets.map((p) => [p.id, p]));
  const found = new Set<DeckDifference>();
  for (const d of file.decks) {
    const mine = decks.get(plan.deckMap.get(d.id) ?? '');
    if (!mine) continue;
    const theirs = statedSettings(d);
    for (const key of ['name', 'color', 'icon', 'description'] as const)
      if (theirs[key] !== undefined && theirs[key] !== mine[key]) found.add(key);
    // A shared deck carries what it inherited here (ADR 0016 section 6): that is no difference.
    const exported = withInheritedSettings([mine], decks, presets, local.defaultPresetId);
    const samePreset = (m: Deck): boolean => {
      if (theirs.presetId === undefined) return true;
      const from = filePresets.get(theirs.presetId ?? '');
      const to = presets.get(m.presetId ?? '');
      return from && to ? sameSettings(from, to) : theirs.presetId === m.presetId;
    };
    const sameStudy = [mine, ...exported].some(
      (m) =>
        samePreset(m) &&
        (theirs.overrides === undefined || stable(theirs.overrides) === stable(m.overrides)),
    );
    if (!sameStudy) found.add('study');
  }
  return DECK_DIFFERENCES.filter((k) => found.has(k));
}

export const noteRef = (b: BundleNote): NoteRef => ({
  id: b.note.id,
  deckId: b.note.deckId,
  ...(b.note.externalId !== undefined ? { externalId: b.note.externalId } : {}),
  ...(b.partOf !== undefined ? { partOf: b.partOf } : {}),
});

/** What replacing the deck would do, in notes. */
export interface ReplacePreview {
  /** Recognised notes: they keep their learning state. Includes `moved` and `restored`. */
  kept: number;
  created: number;
  /** Notes that come from a deck outside of the chosen one. */
  moved: number;
  /** Notes deleted here that come back. */
  restored: number;
  /** Notes of the deck that the file does not have. */
  removed: number;
}

const LOOKUP = 500;

/** Matches local notes that the file has but could not deliver (`ImportBundle.lostNotes`). */
export function lostIn(
  lost: ImportBundle['lostNotes'],
): (n: Pick<Note, 'id' | 'externalId'>) => boolean {
  const ids = new Set(lost?.map((n) => n.id));
  const externalIds = new Set(lost?.map((n) => n.externalId));
  return (n) => ids.has(n.id) || (n.externalId !== undefined && externalIds.has(n.externalId));
}

/** The notes of a file with the local note `applyImport` would match, deleted ones included. */
export async function* matchNotes(
  refs: readonly NoteRef[],
  w: Pick<ImportWriter, 'findNotes'>,
): AsyncGenerator<{ ref: NoteRef; hit: Note | undefined }> {
  for (let i = 0; i < refs.length; i += LOOKUP) {
    const slice = refs.slice(i, i + LOOKUP);
    const found = await w.findNotes({
      externalIds: slice.flatMap((n) => (n.externalId === undefined ? [] : [n.externalId])),
      ids: slice.flatMap((n) => (n.partOf === undefined ? [n.id] : [n.id, n.partOf])),
    });
    const byId = new Map(found.map((n) => [n.id, n]));
    const byExt = new Map(
      // a live note wins over a deleted one with the same external id
      [...found]
        .sort((a, b) => Number(a.deletedAt === null) - Number(b.deletedAt === null))
        .flatMap((n) => (n.externalId === undefined ? [] : [[n.externalId, n] as const])),
    );
    for (const ref of slice) {
      const original = ref.partOf === undefined ? undefined : byId.get(ref.partOf);
      // the first part took the id of the original (see `applyImport`)
      const isPart =
        original?.externalId !== undefined &&
        !!ref.externalId?.startsWith(`${original.externalId}~`);
      const whole = isPart ? undefined : original;
      const ext = ref.externalId === undefined ? undefined : byExt.get(ref.externalId);
      const candidates = [ext, byId.get(ref.id)].filter((x) => x !== undefined);
      const hit = whole ?? candidates.find((x) => x.deletedAt === null) ?? candidates[0];
      yield { ref, hit };
    }
  }
}

/** Counts what `applyImport` with `replace` would do. Reads only. */
export async function previewReplace(
  file: {
    decks: readonly DeckRef[];
    notes: readonly NoteRef[];
    lostNotes?: ImportBundle['lostNotes'];
  },
  localDecks: readonly Deck[],
  targetId: Id,
  w: Pick<ImportWriter, 'findNotes' | 'listNotesByDecks'>,
): Promise<ReplacePreview | null> {
  const plan = planReplace(file.decks, localDecks, targetId);
  if (!plan) return null;
  const inside = new Set(plan.subtree);
  const out: ReplacePreview = { kept: 0, created: 0, moved: 0, restored: 0, removed: 0 };
  const kept = new Set<Id>();
  for await (const { ref, hit } of matchNotes(file.notes, w)) {
    const replacing = plan.deckMap.has(ref.deckId);
    if (!hit) {
      if (replacing) out.created++;
      continue;
    }
    if (kept.has(hit.id)) continue;
    kept.add(hit.id);
    if (!replacing) continue;
    out.kept++;
    if (hit.deletedAt !== null) out.restored++;
    else if (!inside.has(hit.deckId)) out.moved++;
  }
  // a file that brings nothing into the deck does not empty it either
  if (out.kept + out.created === 0) return out;
  const isLost = lostIn(file.lostNotes);
  for (const n of await w.listNotesByDecks(plan.subtree))
    if (!kept.has(n.id) && !isLost(n)) out.removed++;
  return out;
}
