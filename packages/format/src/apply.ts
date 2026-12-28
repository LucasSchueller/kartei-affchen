import {
  cardIdFor,
  newId,
  positionBetween,
  scheduleEquals,
  type Card,
  type CardSpec,
  type Clock,
  type DayPlan,
  type Deck,
  type Glossary,
  type Id,
  type ImportBatch,
  type ImportWriter,
  type IsoDateTime,
  type Link,
  type Note,
  type PresetSettings,
  type ReviewLog,
  DEFAULT_USER_SETTINGS,
  ExamSchema,
  syncRecordId,
} from '@kartei/core';
import {
  compareLogs,
  createResetLog,
  effectiveLogs,
  initialSchedule,
  recomputeSchedule,
  resetFilter,
  snapshotFromSettings,
  applyReview,
  type DayOptions,
} from '@kartei/scheduler';
import { adoptHighlights } from '@kartei/content';
import { generateCardsChecked, parseFields, type CardTypeRegistry } from '@kartei/card-types';
import type {
  BundleCard,
  BundleLog,
  BundleNote,
  ImportBundle,
  ImportProgress,
  ImportReport,
  StructureRule,
} from './bundle.js';
import { lostIn, statedSettings, type ReplaceScope } from './replace.js';
import {
  decksToRevive,
  homeOf,
  loadDeckStates,
  parentsToRevive,
  type RestoreDeleted,
} from './restore.js';
import { compareReleases, deckPackages, packageKeys } from './release.js';
import { sameContent, stable } from './stable.js';
import {
  type CardsWith,
  compareNote,
  compareRecord,
  DEFAULT_UPDATE,
  droppedNotes,
  importMeta,
  lastEdit,
  markDeck,
  markRecord,
  mergedContent,
  isFromFile,
  mergeDeck,
  noteHashes,
  planNoteUpdate,
  type NoteBase,
  type NoteUpdate,
  type UpdateChoices,
} from './update.js';

export interface ApplyImportOptions {
  signal?: AbortSignal;
  onProgress?(p: ImportProgress): void;
  dayFrame: DayOptions;
  registry: CardTypeRegistry;
  settingsFor(deckId: Id): PresetSettings;
  /** Notes per transaction, default 100. */
  batchSize?: number;
  now?: Clock;
  /** Take `bundle.settings` (a restore into a non-empty database needs consent). Default false. */
  applySettings?: boolean;
  /**
   * Make these decks look like the file (ADR 0027): its notes are moved into them, locally deleted
   * ones come back, and at the end the notes and sub-decks the file lacks are soft-deleted. The
   * bundle must already be laid onto the local decks (`remapBundle`).
   */
  replace?: ReplaceScope;
  /**
   * Bring back what the file has and was deleted here (ADR 0032). Default: it stays deleted.
   * Has no effect together with `replace`, which has its own rules.
   */
  restore?: RestoreDeleted;
  /**
   * For notes with the rule 'merge' (ADR 0037): what happens to each group. `scope`: the decks in
   * which notes of the package may have been dropped (`packageScope`). Default: `DEFAULT_UPDATE`.
   */
  update?: UpdateChoices & { scope: readonly Id[] };
}

interface Block {
  decks: Deck[];
  links: Link[];
  notes: Note[];
  cards: Card[];
  logs: ReviewLog[];
}

interface Ctx {
  found: Note[];
  localNotes: Note[];
  cardsByNote: Map<Id, Card[]>;
  /** Logs whose card is gone for good; a card made again under the same id continues them. */
  orphanLogs: Map<Id, ReviewLog[]>;
  decks: Map<Id, Deck>;
  block: Block;
  counters: Counters;
  nextPosition(fromFile?: string): string;
}

type Counters = Pick<ImportReport, 'notes' | 'cards' | 'logs' | 'updatedNoteIds'> & {
  decksRestored: number;
};

type NoteLike = Pick<Note, 'type' | 'typeVersion' | 'fields' | 'tags' | 'tier' | 'sources'> & {
  license?: string | undefined;
  extra?: string | undefined;
};

/** The deleted note alive again in this deck. */
function alive(n: Note, deckId: Id): Note {
  const { updatedBeforeDelete: _edited, ...rest } = n;
  void _edited;
  return { ...rest, deckId, deletedAt: null };
}

/** Content a re-import may replace. `annotation` is the user's own and never overwritten. */
function contentKey(n: NoteLike): string {
  return stable([n.type, n.typeVersion, n.fields, n.tags, n.tier, n.sources, n.license, n.extra]);
}

/** `local` with the highlights of `incoming` in every string whose text is the same. */
function adoptDeep(local: unknown, incoming: unknown): unknown {
  if (typeof local === 'string') {
    return typeof incoming === 'string' ? adoptHighlights(local, incoming) : local;
  }
  if (Array.isArray(local)) {
    return Array.isArray(incoming) ? local.map((x, i) => adoptDeep(x, incoming[i])) : local;
  }
  if (local && typeof local === 'object' && incoming && typeof incoming === 'object') {
    const from = incoming as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(local).map(([k, v]) => [
        k,
        Object.hasOwn(from, k) ? adoptDeep(v, from[k]) : v,
      ]),
    );
  }
  return local;
}

/**
 * Card specs of a note: from the card type, or (unknown type) from the cards of the file.
 * `null` = cannot be determined (fields do not fit the type, or unknown type without cards).
 */
function specsFor(
  registry: CardTypeRegistry,
  note: Pick<Note, 'type' | 'typeVersion' | 'fields'>,
  fileCards: readonly BundleCard[] | undefined,
): CardSpec[] | null {
  const def = registry.get(note.type);
  if (def) {
    try {
      return generateCardsChecked(def, parseFields(def, note.fields, note.typeVersion));
    } catch {
      return null;
    }
  }
  const keyed = (fileCards ?? []).filter((c) => c.key !== undefined);
  return keyed.length > 0 ? keyed.map((c) => ({ ordinal: c.ordinal, key: c.key as string })) : null;
}

/** For `compareNote`: the cards a note has once it takes the content of the file. */
export const cardsWithContent =
  (registry: CardTypeRegistry): CardsWith =>
  (noteId, file) => {
    const specs = specsFor(registry, { ...file, typeVersion: file.typeVersion ?? 1 }, undefined);
    return specs && new Set(specs.map((s) => cardIdFor(noteId, s.key)));
  };

/**
 * Cards the notes of a bundle have after an import into an empty database, for a preview. A shared
 * package carries no cards of its own, its card types create them (same rule as `applyImport`).
 */
export function countBundleCards(notes: readonly BundleNote[], registry: CardTypeRegistry): number {
  return notes.reduce(
    (n, { note, cards }) =>
      n +
      (
        specsFor(registry, { ...note, typeVersion: note.typeVersion ?? 1 }, cards) ??
        (cards ?? []).filter((c) => !c.deletedAt)
      ).length,
    0,
  );
}

/**
 * Fills `scheduler`, `fsrsBefore` and `fsrsAfter` of new logs that lack them. Without 'undo'
 * logs the state is carried along; with them each log is computed from its prefix, so a
 * withdrawn review still gets the state it had when it was written.
 */
async function completeLogs(
  cardId: Id,
  existing: readonly ReviewLog[],
  incoming: readonly (BundleLog & { scheduler: NonNullable<BundleLog['scheduler']> })[],
): Promise<{ added: ReviewLog[]; schedule: ReviewLog['fsrsAfter'] }> {
  const placeholder = initialSchedule();
  const all = [
    ...existing,
    ...incoming.map((l) => ({
      ...l,
      fsrsBefore: l.fsrsBefore ?? placeholder,
      fsrsAfter: l.fsrsAfter ?? placeholder,
    })),
  ].sort(compareLogs) as ReviewLog[];
  const fresh = new Map(incoming.map((l) => [l.id, l]));
  const hasUndo = all.some((l) => l.kind === 'undo');
  const added: ReviewLog[] = [];
  let state = initialSchedule();
  for (let i = 0; i < all.length; i++) {
    const log = all[i] as ReviewLog;
    const src = fresh.get(log.id);
    const before = state;
    if (hasUndo) {
      state = await recomputeSchedule(cardId, all.slice(0, i + 1));
    } else if (log.kind === 'reset') {
      state = initialSchedule();
    } else if (log.kind === 'review' && log.countedForFsrs) {
      state = await applyReview({
        cardId,
        before: state,
        grade: log.rating,
        at: log.at,
        snapshot: log.scheduler,
      });
    }
    if (src) {
      added.push({
        ...log,
        fsrsBefore: src.fsrsBefore ?? before,
        fsrsAfter: src.fsrsAfter ?? state,
      });
    }
  }
  return { added, schedule: await recomputeSchedule(cardId, all) };
}

/**
 * Applies an import bundle through an `ImportWriter` (ADR 0016 section 5). All rules (matching,
 * update, reconcile, merging of logs) live here, the writer only stores. Notes are handled in
 * blocks of one transaction each, so a card never exists without its history, and a run that
 * was aborted continues by running again (everything is idempotent).
 */
export async function applyImport(
  bundle: ImportBundle,
  w: ImportWriter,
  o: ApplyImportOptions,
): Promise<Required<ImportReport>> {
  const now: Clock = o.now ?? (() => new Date());
  const stamp = (): IsoDateTime => now().toISOString();
  const batchSize = o.batchSize ?? 100;
  const report: Required<ImportReport> = {
    notes: {
      created: 0,
      updated: 0,
      unchanged: 0,
      skippedDeleted: 0,
      skippedInvalid: 0,
      skippedDeckDeleted: 0,
      conflicts: 0,
    },
    cards: { created: 0, restored: 0, removed: 0 },
    logs: { added: 0, existing: 0, discarded: 0 },
    decks: { created: 0, updated: 0 },
    glossaries: { created: 0, updated: 0 },
    glossaryEntries: { created: 0, updated: 0, unchanged: 0, skippedDeleted: 0 },
    links: { created: 0, updated: 0, unchanged: 0, discarded: 0 },
    exams: { created: 0, updated: 0, discarded: 0 },
    dayPlans: { created: 0, updated: 0 },
    unsupported: { ...bundle.unsupported },
    updatedNoteIds: [],
    aborted: false,
  };

  // Presets, sources, decks first: idempotent, and notes need their decks.
  if (o.signal?.aborted) return { ...report, aborted: true };
  const choices: UpdateChoices = o.update ?? DEFAULT_UPDATE;
  const pkg = bundle.package;
  const nothingNew =
    choices.created === 'skip' && choices.changed === 'keep' && choices.conflicts === 'mine';
  const rule: StructureRule =
    bundle.structureUpdate === 'merge' && choices.changed === 'keep'
      ? 'never'
      : (bundle.structureUpdate ?? 'never');
  const head = await prepareDecks(bundle, w, stamp, report, o.replace, rule, choices);
  if (o.applySettings && bundle.settings) {
    head.settings = {
      ...DEFAULT_USER_SETTINGS,
      ...bundle.settings,
      updatedAt: stamp(),
    };
  }
  const presets = takeNew(
    nothingNew ? [] : bundle.presets,
    await w.findPresets(bundle.presets.map((p) => p.id)),
    o.replace ? (o.replace.settings === 'file' ? 'always' : 'never') : rule,
    pkg !== undefined,
  );
  const sources = takeNew(
    nothingNew ? [] : bundle.sources,
    await w.findSources(bundle.sources.map((p) => p.id)),
    rule,
    pkg !== undefined,
  );
  if (presets.length > 0) head.presets = presets;
  if (sources.length > 0) head.sources = sources;
  if (Object.keys(head).length > 0)
    await w.commit({ ...head, contentTimes: timesOf(bundle, head) });

  // New cards go behind the existing ones, in bundle order. Only new cards consume a position,
  // so an aborted and resumed run ends with the same positions as an uninterrupted one.
  let lastPosition: string | null = await w.lastCardPosition();
  const nextPosition = (fromFile?: string): string => {
    if (fromFile === undefined) return (lastPosition = positionBetween(lastPosition, null));
    if (lastPosition === null || fromFile > lastPosition) lastPosition = fromFile;
    return fromFile;
  };
  const seenNoteIds = new Set<Id>();
  /** File note id to local note id, for notes found by `externalId` under another local id. */
  const noteIdMap = new Map<Id, Id>();
  const seenExternalIds = new Set<string>();
  const logOwner = new Map<Id, Id>();
  const replace = o.replace;
  const restore = replace ? undefined : o.restore;
  const fileDecks = new Map(bundle.decks.map((d) => [d.id, d]));
  /** Notes brought back in this run; the parts of a split note share one. */
  const revivedNotes = new Set<Id>();
  /** Local ids of all notes the file knows; only filled when notes may be removed. */
  const keptNotes = new Set<Id>();
  /** Kept notes that ended up in the replaced decks. */
  const keptInside = new Set<Id>();
  // Anki notes remember when the app took them over, so that a later import can tell local edits.
  const stampsImport = (bn: BundleNote): boolean =>
    bn.update === 'ifSourceChanged' || (replace !== undefined && bundle.origin === 'anki');

  const total = bundle.notes.length;
  for (let start = 0; start < total; start += batchSize) {
    if (o.signal?.aborted) {
      report.aborted = true;
      return report;
    }
    const slice = bundle.notes.slice(start, start + batchSize);
    const block: Block = { decks: [], links: [], notes: [], cards: [], logs: [] };
    const counters: Counters = {
      notes: {
        created: 0,
        updated: 0,
        unchanged: 0,
        skippedDeleted: 0,
        skippedInvalid: 0,
        skippedDeckDeleted: 0,
        conflicts: 0,
      },
      cards: { created: 0, restored: 0, removed: 0 },
      logs: { added: 0, existing: 0, discarded: 0 },
      updatedNoteIds: [],
      decksRestored: 0,
    };
    const found = await w.findNotes({
      externalIds: slice.flatMap((b) =>
        b.note.externalId === undefined ? [] : [b.note.externalId],
      ),
      ids: slice.flatMap((b) => (b.partOf === undefined ? [b.note.id] : [b.note.id, b.partOf])),
    });
    const localNotes = found.filter((n) => n.deletedAt === null);
    const cardsByNote = new Map<Id, Card[]>();
    const withCards = replace || restore ? found : localNotes;
    for (const c of await w.listCardsByNotes(withCards.map((n) => n.id))) {
      cardsByNote.set(c.noteId, [...(cardsByNote.get(c.noteId) ?? []), c]);
    }
    const orphanLogs = await logsOfNewCards(slice, found);
    const deckIds = slice.map((b) => b.note.deckId);
    const decks = restore
      ? await loadDeckStates([...fileDecks.keys(), ...deckIds, ...found.map((n) => n.deckId)], w)
      : new Map((await w.findDecks([...new Set(deckIds)])).map((d) => [d.id, d]));

    for (const bn of slice) {
      await processNote(bn, {
        found,
        localNotes,
        cardsByNote,
        orphanLogs,
        decks,
        block,
        counters,
        nextPosition,
      });
    }

    if (restore) block.links.push(...(await linksOfRevived(block.notes, found)));
    if (block.notes.length + block.cards.length + block.logs.length + block.decks.length > 0) {
      const records = {
        decks: block.decks,
        links: block.links,
        notes: block.notes,
        cards: block.cards,
        logs: block.logs,
      };
      await w.commit({ ...records, contentTimes: timesOf(bundle, records, slice) });
    }
    for (const k of [
      'created',
      'updated',
      'unchanged',
      'skippedDeleted',
      'skippedInvalid',
      'skippedDeckDeleted',
      'conflicts',
    ] as const) {
      report.notes[k] += counters.notes[k];
    }
    if (replace || restore) {
      for (const k of ['restored', 'moved'] as const)
        report.notes[k] = (report.notes[k] ?? 0) + (counters.notes[k] ?? 0);
    }
    if (counters.notes.declined)
      report.notes.declined = (report.notes.declined ?? 0) + counters.notes.declined;
    if (counters.cards.reset) report.cards.reset = (report.cards.reset ?? 0) + counters.cards.reset;
    if (counters.decksRestored > 0)
      report.decks.restored = (report.decks.restored ?? 0) + counters.decksRestored;
    for (const k of ['created', 'restored', 'removed'] as const)
      report.cards[k] += counters.cards[k];
    for (const k of ['added', 'existing', 'discarded'] as const) report.logs[k] += counters.logs[k];
    report.updatedNoteIds.push(...counters.updatedNoteIds);
    o.onProgress?.({ phase: 'notes', done: Math.min(start + batchSize, total), total });
  }
  if (o.signal?.aborted) return { ...report, aborted: true };
  if (!nothingNew) await applyExtras(bundle, w, stamp, report, noteIdMap, keptInside, rule);
  // Last, so that an aborted or failed run never removes anything. A file that brought nothing
  // usable into the deck does not empty it either.
  if (replace && keptInside.size > 0) await removeRest(replace);
  if (!replace && pkg && o.update?.dropped === 'remove' && keptNotes.size > 0)
    await removeDropped(o.update.scope);
  if (!report.aborted) await rememberRelease();
  return report;

  /** Logs that exist for the cards the new notes will get. */
  async function logsOfNewCards(
    slice: readonly BundleNote[],
    found: readonly Note[],
  ): Promise<Map<Id, ReviewLog[]>> {
    const ids = new Set(found.map((n) => n.id));
    const cardIds = slice.flatMap((b) =>
      ids.has(b.note.id)
        ? []
        : (specsFor(o.registry, b.note, b.cards) ?? []).map((x) => cardIdFor(b.note.id, x.key)),
    );
    const out = new Map<Id, ReviewLog[]>();
    for (const l of cardIds.length > 0 ? await w.listLogsByCards(cardIds) : [])
      out.set(l.cardId, [...(out.get(l.cardId) ?? []), l]);
    return out;
  }

  /** The note with its package and what the file said (ADR 0037). */
  function marked(note: Note, base: NoteBase, created = false): Note {
    if (!pkg) return note;
    const meta = importMeta(note);
    // An own note that comes back from someone else stays an own one: it can never be dropped.
    const theirs = meta?.package !== undefined || isFromFile(note) || created;
    const next = { ...meta, ...(theirs ? { package: pkg.key } : {}), base };
    return stable(next) === stable(meta) ? note : { ...note, import: next };
  }

  /** Last of all: the root decks remember which version is here now. */
  async function rememberRelease(): Promise<void> {
    // everything new was left out: it is still to come
    if (!pkg || (nothingNew && !replace && (report.notes.declined ?? 0) > 0)) return;
    const keys = packageKeys(pkg);
    const decks = (await w.findDecks(pkg.markDecks)).filter((d) => d.deletedAt === null);
    const importedAt = stamp();
    const out = decks.flatMap((d) => {
      const marks = deckPackages(d);
      const mine = Object.entries(marks).filter(([k]) => keys.has(k));
      const older = mine.some(([, here]) => compareReleases(pkg, here) === 'older');
      if (older && !replace && choices.changed === 'keep') return [];
      const others = Object.fromEntries(Object.entries(marks).filter(([k]) => !keys.has(k)));
      const release = {
        ...(pkg.version !== undefined ? { version: pkg.version } : {}),
        ...(pkg.createdAt !== undefined ? { createdAt: pkg.createdAt } : {}),
        importedAt,
      };
      return [{ ...d, packages: { ...others, [pkg.key]: release } }];
    });
    if (out.length > 0) await w.commit({ decks: out });
  }

  /** Removes what the package does not have any more, and its decks that are empty then. */
  async function removeDropped(scope: readonly Id[]): Promise<void> {
    if (!pkg) return;
    const dropped = await droppedNotes({ ...bundle, package: pkg }, keptNotes, scope, w);
    if (!(await removeNotes(dropped.map((n) => n.id)))) return;
    const candidates = (await w.findDecks(scope)).filter((d) => d.deletedAt === null);
    const byId = new Map(candidates.map((d) => [d.id, d]));
    const emptied = new Set<Id>();
    for (const n of dropped)
      for (let id: Id | null = n.deckId; id !== null && !emptied.has(id);) {
        // own decks stay, even if only notes of the package were in them
        const from = byId.has(id) ? importMeta(byId.get(id) as Deck)?.package : undefined;
        if (from === undefined || !packageKeys(pkg).has(from)) break;
        emptied.add(id);
        id = byId.get(id)?.parentId ?? null;
      }
    await removeDecks(candidates, scope, fileDecks.keys(), (d) => emptied.has(d.id));
  }

  async function removeRest(scope: ReplaceScope): Promise<void> {
    const isLost = lostIn(bundle.lostNotes);
    const rest = (await w.listNotesByDecks(scope.subtree))
      .filter((n) => !keptNotes.has(n.id) && !isLost(n))
      .map((n) => n.id);
    if (!(await removeNotes(rest))) return;
    // Sub-decks the file lacks, unless they still hold something (notes the file keeps elsewhere).
    const candidates = (await w.findDecks(scope.subtree)).filter((d) => d.deletedAt === null);
    await removeDecks(candidates, scope.subtree, scope.deckIds, () => true);
  }

  /** False if the run was aborted in between. */
  async function removeNotes(all: readonly Id[]): Promise<boolean> {
    report.notes.removed = 0;
    for (let i = 0; i < all.length; i += batchSize) {
      if (o.signal?.aborted) {
        report.aborted = true;
        return false;
      }
      const ids = all.slice(i, i + batchSize);
      await w.softDeleteNotes(ids);
      report.notes.removed += ids.length;
    }
    return true;
  }

  /** Removes the candidates that are neither needed nor above something needed. */
  async function removeDecks(
    candidates: readonly Deck[],
    scope: readonly Id[],
    keepIds: Iterable<Id>,
    may: (d: Deck) => boolean,
  ): Promise<void> {
    const needed = new Set<Id>([
      ...keepIds,
      ...(await w.listNotesByDecks(scope)).map((n) => n.deckId),
      ...candidates.filter((d) => !may(d)).map((d) => d.id),
    ]);
    const byId = new Map(candidates.map((d) => [d.id, d]));
    for (const id of [...needed]) {
      let parent = byId.get(id)?.parentId ?? null;
      while (parent !== null && !needed.has(parent)) {
        needed.add(parent);
        parent = byId.get(parent)?.parentId ?? null;
      }
    }
    const t = stamp();
    const gone = candidates
      .filter((d) => !needed.has(d.id))
      .map((d) => ({ ...d, deletedAt: t, updatedAt: t }));
    if (gone.length > 0) await w.commit({ decks: gone });
    report.decks.removed = gone.length;
  }

  /** Links that were deleted together with a note come back with it, the user's own included. */
  async function linksOfRevived(notes: readonly Note[], found: readonly Note[]): Promise<Link[]> {
    const goneAt = new Map(
      found.flatMap((n) => (n.deletedAt === null ? [] : [[n.id, n.deletedAt] as const])),
    );
    const ids = notes.flatMap((n) => (goneAt.has(n.id) ? [n.id] : []));
    if (ids.length === 0) return [];
    const t = stamp();
    return (await w.listLinksByNotes(ids))
      .filter((l) => l.deletedAt !== null && l.deletedAt === goneAt.get(l.fromNoteId))
      .map((l) => ({ ...l, deletedAt: null, updatedAt: t }));
  }

  /** Brings the deck back if it was deleted, with the deleted decks above it. */
  function reviveDeck(id: Id, ctx: Ctx): void {
    for (const r of decksToRevive(id, ctx.decks, fileDecks)) {
      const deck = revivedDeck(
        ctx.decks.get(r.id) as Deck,
        fileDecks.get(r.id) as Deck,
        r.parentId,
        rule,
        stamp(),
        pkg?.key,
      );
      ctx.decks.set(deck.id, deck);
      ctx.block.decks.push(deck);
      ctx.counters.decksRestored++;
    }
  }

  function keep(id: Id, inside: boolean): void {
    keptNotes.add(id);
    if (inside) keptInside.add(id);
  }

  async function processNote(bn: BundleNote, ctx: Ctx): Promise<void> {
    const input = bn.note;
    const ext = input.externalId;
    const match = (list: readonly Note[]): Note | undefined =>
      (ext === undefined ? undefined : list.find((n) => n.externalId === ext)) ??
      list.find((n) => n.id === input.id);
    const inside = replace?.deckIds.has(input.deckId) ?? false;
    const local = match(ctx.localNotes) ?? (inside || restore ? match(ctx.found) : undefined);
    const specsOfFile = specsFor(o.registry, input, bn.cards);
    const c = ctx.counters;
    if (seenNoteIds.has(input.id) || (ext !== undefined && seenExternalIds.has(ext))) {
      c.notes.skippedInvalid++;
      return;
    }
    const whole = bn.partOf === undefined ? undefined : ctx.found.find((n) => n.id === bn.partOf);
    // On another device the first part took the id of the original; then the parts belong together.
    const wholeIsPart =
      whole?.externalId !== undefined && !!ext?.startsWith(`${whole.externalId}~`);
    if (whole && !wholeIsPart && inside) {
      if (!keptNotes.has(whole.id)) await keepWhole(whole, bn, ctx);
      return;
    }
    if (whole && !wholeIsPart && restore && whole.deletedAt !== null) {
      if (!revivedNotes.has(whole.id)) await keepWhole(whole, bn, ctx);
      return;
    }
    if (whole && !wholeIsPart) {
      keep(whole.id, false);
      if (whole.deletedAt !== null) c.notes.skippedDeleted++;
      else c.notes.unchanged++;
      return;
    }
    seenNoteIds.add(input.id);
    if (local && local.id !== input.id) noteIdMap.set(input.id, local.id);
    if (ext !== undefined) seenExternalIds.add(ext);

    if (!local) {
      const goneLocally =
        ctx.found.some((n) => n.deletedAt !== null && ext !== undefined && n.externalId === ext) ||
        ctx.found.some((n) => n.deletedAt !== null && n.id === input.id);
      if (goneLocally) {
        c.notes.skippedDeleted++;
        return;
      }
      if (specsOfFile === null && o.registry.get(input.type)) {
        c.notes.skippedInvalid++;
        return;
      }
      if (bn.update === 'merge' && choices.created === 'skip') {
        c.notes.declined = (c.notes.declined ?? 0) + 1;
        return;
      }
      if (restore) reviveDeck(input.deckId, ctx);
      const deck = ctx.decks.get(input.deckId);
      if (!deck) {
        c.notes.skippedInvalid++;
        return;
      }
      if (deck.deletedAt !== null) {
        c.notes.skippedDeckDeleted++;
        return;
      }
      const t = stamp();
      const meta = importMeta(input);
      const created: Note = {
        ...input,
        ...(stampsImport(bn) ? { import: { ...meta, importedAt: t } } : {}),
        createdAt: stampsImport(bn) ? t : (input.createdAt ?? t),
        updatedAt: stampsImport(bn) ? t : (input.updatedAt ?? input.createdAt ?? t),
        deletedAt: null,
      };
      const note = marked(created, noteHashes(created), true);
      ctx.block.notes.push(note);
      c.notes.created++;
      keep(note.id, inside);
      await reconcileCards(bn, note, undefined, specsOfFile, false, ctx);
      return;
    }

    // Existing note: decide whether the content changes.
    const inputUpdated = input.updatedAt ?? input.createdAt ?? '';
    const edited = lastEdit(local);
    let next: Note = local;
    let contentChanged = false;
    let conflict = false;
    /** Edited locally: only highlights are added, everything else stays. */
    let adopted: Pick<Note, 'fields' | 'extra'> | undefined;
    /** Rule 'merge': the parts to take, and what to remember about the file. */
    let update: NoteUpdate | undefined;
    let declined = false;
    /** Remembers the conversion that was compared, so the same file never offers it again. */
    let seenOnly = false;
    const sameContent = contentKey(local) === contentKey(input);
    if (
      bundle.origin === 'anki' &&
      local.type !== input.type &&
      importMeta(local)?.ankiModified === undefined
    ) {
      // Our own export writes most card types as plain cards (ADR 0021). Coming back, such a copy
      // must never replace the original: its structure and its cards would be lost.
      conflict = true;
    } else if (bn.update === 'merge') {
      const comparison = compareNote(
        local,
        input,
        ctx.cardsByNote.get(local.id) ?? [],
        cardsWithContent(o.registry),
      );
      update = planNoteUpdate(local, input, comparison, choices);
      contentChanged = update.take.size > 0;
      conflict = comparison.conflicts.some((p) => !update?.take.has(p));
      declined = comparison.changed.some((p) => !update?.take.has(p));
    } else if (bn.update === 'always') {
      contentChanged = !sameContent;
    } else if (bn.update === 'ifNewer') {
      contentChanged = !sameContent && inputUpdated > (edited ?? local.updatedAt);
      conflict = !sameContent && !contentChanged && edited === undefined;
    } else {
      const theirs = importMeta(input)?.ankiModified;
      const mine = importMeta(local);
      if (theirs !== mine?.ankiModified) {
        if (mine?.importedAt !== undefined && edited === mine.importedAt) {
          contentChanged = true;
        } else conflict = true;
      } else if (
        (importMeta(input)?.converter ?? 1) > (mine?.converter ?? 1) &&
        local.type === input.type &&
        !sameContent
      ) {
        // Same source, better conversion.
        if (mine?.importedAt !== undefined && edited === mine.importedAt) {
          contentChanged = true;
        } else {
          const merged = {
            fields: adoptDeep(local.fields, input.fields) as Note['fields'],
            ...(local.extra !== undefined
              ? { extra: adoptHighlights(local.extra, input.extra ?? '') }
              : {}),
          };
          if (stable([merged.fields, merged.extra]) !== stable([local.fields, local.extra]))
            adopted = merged;
          else seenOnly = true;
        }
      }
    }
    if (contentChanged) {
      const t = stamp();
      const source = update ? mergedContent(local, input, update.take) : input;
      const { license, extra, ...rest } = local as Note & { license?: string; extra?: string };
      void license;
      void extra;
      next = {
        ...rest,
        type: source.type,
        typeVersion: source.typeVersion,
        fields: source.fields,
        tags: source.tags,
        tier: source.tier,
        sources: source.sources,
        ...(source.license !== undefined ? { license: source.license } : {}),
        ...(source.extra !== undefined ? { extra: source.extra } : {}),
        ...(stampsImport(bn)
          ? { import: { ...importMeta(input), importedAt: t } }
          : importMeta(input) && !update
            ? { import: importMeta(input) }
            : {}),
        updatedAt: bn.update === 'ifNewer' ? inputUpdated : t,
      };
      c.updatedNoteIds.push(local.id);
    } else if (adopted || seenOnly) {
      const converter = importMeta(input)?.converter;
      next = {
        ...local,
        ...adopted,
        // `importedAt` stays older than `updatedAt`: the note still counts as edited locally.
        import: { ...importMeta(local), ...(converter !== undefined ? { converter } : {}) },
        updatedAt: adopted ? stamp() : local.updatedAt,
      };
      if (adopted) c.updatedNoteIds.push(local.id);
    }
    if (update) next = marked(next, update.base);
    // After "replace a deck" the note is as in the file, unless the original had to stay.
    else if (bn.update === 'always' && !conflict) next = marked(next, noteHashes(input));
    const placed = place(next, input.deckId, inside, ctx);
    const revived = local.deletedAt !== null;
    const moved = placed.deckId !== local.deckId;
    if (placed !== next) {
      const t = stamp();
      const meta = importMeta(placed);
      const asInFile =
        stampsImport(bn) &&
        !conflict &&
        !adopted &&
        !seenOnly &&
        // brought back as it was, with edits made here: it still counts as edited
        (contentChanged || sameContent);
      next = {
        ...placed,
        // content as in the file: moving it here is no local edit
        ...(asInFile && meta ? { import: { ...meta, importedAt: t } } : {}),
        updatedAt: t,
      };
    }
    if (next !== local) ctx.block.notes.push(next);
    if (revived && conflict && restore) c.notes.conflicts++;
    if (revived) c.notes.restored = (c.notes.restored ?? 0) + 1;
    else if (conflict) c.notes.conflicts++;
    else if (contentChanged || adopted) c.notes.updated++;
    else if (declined) c.notes.declined = (c.notes.declined ?? 0) + 1;
    else if (moved) c.notes.moved = (c.notes.moved ?? 0) + 1;
    else c.notes.unchanged++;
    keep(local.id, inside);

    const desired = specsFor(o.registry, next, bn.cards);
    const fileNewer =
      bn.update === 'ifNewer' &&
      bundle.kind !== 'share' &&
      inputUpdated > (edited ?? local.updatedAt) &&
      (bn.cards?.length ?? 0) > 0;
    await reconcileCards(
      bn,
      next,
      ctx.cardsByNote.get(local.id) ?? [],
      desired,
      fileNewer,
      ctx,
      revived && restore?.progress === 'discard',
    );
  }

  /** The original of a note our own export had to split: it stays as it is, or comes back. */
  async function keepWhole(whole: Note, part: BundleNote, ctx: Ctx): Promise<void> {
    const c = ctx.counters.notes;
    const placed = place(whole, part.note.deckId, replace !== undefined, ctx);
    keep(whole.id, true);
    if (placed === whole) {
      c.unchanged++;
      return;
    }
    const next = { ...placed, updatedAt: stamp() };
    ctx.block.notes.push(next);
    if (whole.deletedAt === null) {
      c.moved = (c.moved ?? 0) + 1;
      return;
    }
    c.restored = (c.restored ?? 0) + 1;
    await reconcileCards(
      { note: part.note, update: part.update, media: [] },
      next,
      ctx.cardsByNote.get(whole.id) ?? [],
      specsFor(o.registry, next, undefined),
      false,
      ctx,
      restore?.progress === 'discard',
    );
  }

  /**
   * The note alive and in the deck the file names, if that deck is being replaced. A deleted note
   * that is brought back goes to its own deck, which comes back with it.
   */
  function place(note: Note, deckId: Id, inside: boolean, ctx: Ctx): Note {
    if (restore && note.deletedAt !== null) {
      const home = homeOf(note.deckId, deckId, ctx.decks, fileDecks);
      reviveDeck(home, ctx);
      revivedNotes.add(note.id);
      return alive(note, home);
    }
    if (!inside || (note.deletedAt === null && note.deckId === deckId)) return note;
    return alive(note, deckId);
  }

  async function reconcileCards(
    bn: BundleNote,
    note: Note,
    existing: readonly Card[] | undefined,
    desired: CardSpec[] | null,
    takeFileValues: boolean,
    ctx: Ctx,
    discardProgress = false,
  ): Promise<void> {
    const c = ctx.counters;
    const noteId = note.id;
    const byId = new Map((existing ?? []).map((x) => [x.id, x]));
    const fileCards = bn.cards ?? [];
    const byKey = new Map(
      fileCards.flatMap((f) => (f.key === undefined ? [] : [[f.key, f] as const])),
    );
    const byFileId = new Map(fileCards.map((f) => [f.id, f]));
    const specs = desired ?? [];
    const wanted = new Set(specs.map((s) => cardIdFor(noteId, s.key)));
    // Soft-deleted cards of a backup that the note does not produce any more (their key is gone
    // from the fields): kept with their logs, so a later change of mode brings the state back.
    const restoreFile = bundle.origin === 'lernpaket' && bundle.kind === 'backup';
    const ghosts = new Map<Id, BundleCard>();
    if (restoreFile && desired !== null) {
      for (const f of fileCards) {
        if (f.deletedAt === undefined || f.deletedAt === null) continue;
        const target =
          f.key !== undefined ? cardIdFor(noteId, f.key) : noteId === bn.note.id ? f.id : undefined;
        if (target !== undefined && !wanted.has(target)) ghosts.set(target, f);
      }
    }

    // file card id -> local card id (only cards that exist after the import)
    const idMap = new Map<Id, Id>();
    for (const id of wanted) idMap.set(id, id);
    for (const f of fileCards) {
      const target =
        f.key !== undefined ? cardIdFor(noteId, f.key) : noteId === bn.note.id ? f.id : undefined;
      if (target !== undefined && (wanted.has(target) || ghosts.get(target) === f))
        idMap.set(f.id, target);
    }
    const incoming = new Map<Id, BundleLog[]>();
    for (const l of bn.logs ?? []) {
      const target = idMap.get(l.cardId);
      if (target === undefined) c.logs.discarded++;
      else incoming.set(target, [...(incoming.get(target) ?? []), { ...l, cardId: target }]);
    }
    const logsOf = new Set([...incoming.keys(), ...(discardProgress ? byId.keys() : [])]);
    const stored = logsOf.size > 0 ? await w.listLogsByCards([...logsOf]) : ([] as ReviewLog[]);
    // A log id that exists for another card must not count for this one (ids are global).
    const storedIds = new Set(stored.map((l) => l.id));
    const foreign = new Set(
      incoming.size > 0
        ? await w.findLogIds(
            [...incoming.values()].flat().flatMap((l) => (storedIds.has(l.id) ? [] : [l.id])),
          )
        : [],
    );

    // A new note was looked up with its block; an old one rarely gets a card it never had.
    const missing = existing ? [...wanted].filter((id) => !byId.has(id) && !incoming.has(id)) : [];
    const orphans = new Map(existing ? [] : ctx.orphanLogs);
    for (const l of missing.length > 0 ? await w.listLogsByCards(missing) : [])
      orphans.set(l.cardId, [...(orphans.get(l.cardId) ?? []), l]);

    const deckId = note.deckId;
    const entries = [
      ...specs.map((spec) => {
        const id = cardIdFor(noteId, spec.key);
        return {
          id,
          ordinal: spec.ordinal,
          fc: byKey.get(spec.key) ?? byFileId.get(id),
          ghost: false,
        };
      }),
      ...[...ghosts].map(([id, fc]) => ({ id, ordinal: fc.ordinal, fc, ghost: true })),
    ];
    for (const { id, ordinal, fc, ghost } of entries) {
      const ex = byId.get(id);
      let card: Card | undefined;
      // A backup restored into a new card keeps the stamps of the file.
      const keepStamps = restoreFile && !ex && fc?.updatedAt !== undefined;
      if (!ex) {
        const t = stamp();
        const history = incoming.has(id) ? [] : (orphans.get(id) ?? []);
        card = {
          id,
          noteId,
          ordinal,
          position: ctx.nextPosition(fc?.position),
          // Other devices compute it from the logs as well.
          schedule:
            history.length > 0
              ? await recomputeSchedule(id, history)
              : (fc?.schedule ?? initialSchedule()),
          suspended: fc?.suspended ?? false,
          ...(fc?.buriedUntil !== undefined ? { buriedUntil: fc.buriedUntil } : {}),
          ...(fc?.flags !== undefined ? { flags: fc.flags } : {}),
          ...(fc?.markNote !== undefined ? { markNote: fc.markNote } : {}),
          createdAt: keepStamps ? (fc?.createdAt ?? t) : t,
          updatedAt: keepStamps ? (fc?.updatedAt ?? t) : t,
          deletedAt: ghost ? (fc?.deletedAt ?? t) : null,
        };
        if (!ghost) c.cards.created++;
      } else if (!ghost) {
        let next: Card = ex;
        if (ex.deletedAt !== null) {
          next = { ...next, deletedAt: null };
          c.cards.restored++;
        }
        if (ex.ordinal !== ordinal) next = { ...next, ordinal };
        if (takeFileValues && fc && (fc.updatedAt ?? '') > ex.updatedAt) {
          next = {
            ...next,
            suspended: fc.suspended ?? next.suspended,
            ...(fc.position !== undefined ? { position: fc.position } : {}),
            ...(fc.buriedUntil !== undefined ? { buriedUntil: fc.buriedUntil } : {}),
            ...(fc.flags !== undefined ? { flags: fc.flags } : {}),
            ...(fc.markNote !== undefined ? { markNote: fc.markNote } : {}),
          };
        }
        if (next !== ex) card = { ...next, updatedAt: stamp() };
      }

      const logsNow = stored.filter((l) => l.cardId === id);
      const logsIn = incoming.get(id);
      // A share never changes the learning state of an existing card (ADR 0016 section 5).
      if (logsIn && ex && bundle.kind === 'share') c.logs.discarded += logsIn.length;
      else if (logsIn) {
        const mine = stored.filter((l) => l.cardId === id);
        const known = new Set(mine.map((l) => l.id));
        const knownTimes = new Set(mine.map((l) => l.at));
        const seen = new Set<string>();
        const fresh = logsIn.filter((l) => {
          // A review that left the app as `.apkg` and comes back has another log id, but the
          // same card and millisecond (ADR 0021): it is the same review.
          const fromAnki = (l as { import?: { source?: string } }).import?.source === 'anki';
          if (known.has(l.id) || (fromAnki && knownTimes.has(l.at))) {
            c.logs.existing++;
            return false;
          }
          const owner = logOwner.get(l.id);
          if (foreign.has(l.id) || (owner !== undefined && owner !== id) || seen.has(l.id)) {
            c.logs.discarded++;
            return false;
          }
          seen.add(l.id);
          logOwner.set(l.id, id);
          return true;
        });
        if (fresh.length > 0) {
          const snapshot = snapshotFromSettings(o.settingsFor(deckId), null, o.dayFrame);
          const done = await completeLogs(
            id,
            mine,
            fresh.map((l) => ({ ...l, scheduler: l.scheduler ?? snapshot })),
          );
          ctx.block.logs.push(...done.added);
          logsNow.push(...done.added);
          c.logs.added += done.added.length;
          const base = card ?? ex;
          if (base)
            card = {
              ...base,
              schedule: done.schedule,
              updatedAt: keepStamps ? base.updatedAt : stamp(),
            };
        }
      }
      const current = card ?? ex;
      if (discardProgress && !ghost && current) {
        const isVoid = resetFilter(id, logsNow);
        if (
          !effectiveLogs(logsNow).every(isVoid) ||
          !scheduleEquals(current.schedule, initialSchedule())
        ) {
          const t = stamp();
          // a log, not only the schedule: sync recomputes the schedule from the logs
          ctx.block.logs.push(
            createResetLog({
              id: newId(),
              cardId: id,
              before: current.schedule,
              logs: logsNow,
              at: t,
              deviceId: (restore as RestoreDeleted).deviceId,
              snapshot: snapshotFromSettings(o.settingsFor(deckId), null, o.dayFrame),
            }),
          );
          card = { ...current, schedule: initialSchedule(), suspended: false, updatedAt: t };
          c.cards.reset = (c.cards.reset ?? 0) + 1;
        }
      }
      if (card) ctx.block.cards.push(card);
    }

    if (desired !== null) {
      for (const ex of byId.values()) {
        if (ex.deletedAt === null && !wanted.has(ex.id)) {
          const t = stamp();
          ctx.block.cards.push({ ...ex, deletedAt: t, updatedAt: t });
          c.cards.removed++;
        }
      }
    }
  }
}

/**
 * How old the file's content is, per record (see `ImportBatch.contentTimes`). Notes and their cards
 * go by the note in the file: what gets stored may carry the time of the import instead.
 */
function timesOf(
  bundle: ImportBundle,
  batch: ImportBatch,
  fromFile: readonly BundleNote[] = [],
): Record<Id, IsoDateTime> {
  const times: Record<Id, IsoDateTime> = {};
  const set = (id: Id, at: IsoDateTime | undefined): void => {
    if (at !== undefined && at !== bundle.undatedStamp) times[id] = at;
  };
  for (const list of [
    batch.presets,
    batch.sources,
    batch.decks,
    batch.glossaries,
    batch.glossaryEntries,
    batch.links,
    batch.exams,
    batch.dayPlans,
  ])
    for (const x of list ?? []) set(x.id, x.updatedAt);
  const notes = new Map(fromFile.map((bn) => [bn.note.id, bn]));
  const noteTime = (id: Id): IsoDateTime | undefined => {
    const note = notes.get(id)?.note;
    if (!note) return undefined;
    const anki = importMeta(note)?.ankiModified;
    if (anki !== undefined) {
      const at = new Date(anki * 1000);
      return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
    }
    return note.updatedAt ?? note.createdAt ?? bundle.madeAt;
  };
  for (const n of batch.notes ?? []) set(n.id, noteTime(n.id));
  for (const c of batch.cards ?? []) {
    const own = notes.get(c.noteId)?.cards?.find((x) => x.updatedAt === c.updatedAt);
    set(c.id, own?.updatedAt ?? noteTime(c.noteId));
  }
  if (batch.settings) set(syncRecordId('settings', batch.settings), bundle.madeAt);
  return times;
}

/** Decks of the bundle: new ones as given, existing ones keep parent and position. */
async function prepareDecks(
  bundle: ImportBundle,
  w: ImportWriter,
  stamp: () => IsoDateTime,
  report: ImportReport,
  replace: ReplaceScope | undefined,
  rule: StructureRule,
  choices: UpdateChoices,
): Promise<NonNullable<Parameters<ImportWriter['commit']>[0]>> {
  const head: NonNullable<Parameters<ImportWriter['commit']>[0]> = {};
  if (bundle.decks.length === 0) return head;
  const existing = await loadDeckStates(
    bundle.decks.map((d) => d.id),
    w,
  );
  // Without new notes there is nothing for new decks to hold.
  const skipNew = bundle.structureUpdate === 'merge' && choices.created === 'skip';
  const fileDecks = skipNew ? bundle.decks.filter((d) => existing.has(d.id)) : bundle.decks;
  // A new deck never ends up at the top because the decks above it were deleted (ADR 0032).
  const parents = new Map(parentsToRevive(fileDecks, existing).map((r) => [r.id, r]));
  const pkg = bundle.package;
  const mark = (deck: Deck, file: Deck): Deck => (pkg ? markDeck(deck, file) : deck);
  /** Only a deck the package brought along may go with it. */
  const create = (deck: Deck, file: Deck): Deck => {
    const marked = mark(deck, file);
    return pkg ? { ...marked, import: { ...importMeta(marked), package: pkg.key } } : marked;
  };
  const out: Deck[] = [];
  for (const d of fileDecks) {
    const ex = existing.get(d.id);
    if (!ex) {
      out.push(create(d, d));
      report.decks.created++;
      continue;
    }
    if (ex.deletedAt !== null && replace?.deckIds.has(d.id)) {
      out.push(mark({ ...d, createdAt: ex.createdAt, updatedAt: stamp(), deletedAt: null }, d));
      report.decks.created++;
      continue;
    }
    if (replace?.deckIds.has(d.id)) {
      const next: Deck = { ...ex, ...statedSettings(d) };
      const same = replace.settings !== 'file' || stable(next) === stable(ex);
      const marked = mark(same ? ex : { ...next, updatedAt: stamp() }, d);
      if (stable(marked) !== stable(ex)) out.push(marked);
      if (!same) report.decks.updated++;
      continue;
    }
    const parent = parents.get(d.id);
    if (parent) {
      out.push(revivedDeck(ex, d, parent.parentId, rule, stamp(), pkg?.key));
      report.decks.restored = (report.decks.restored ?? 0) + 1;
      continue;
    }
    if (ex.deletedAt !== null) continue;
    const next = updatedDeck(ex, d, rule, stamp, pkg?.key);
    if (next === ex) continue;
    out.push(next);
    // otherwise only the comparison basis was missing
    if (next.updatedAt !== ex.updatedAt) report.decks.updated++;
  }
  if (out.length > 0) head.decks = out;
  return head;
}

/** A deleted deck alive again; name and look follow the rule for existing decks. */
function revivedDeck(
  ex: Deck,
  d: Deck,
  parentId: Id | null,
  rule: StructureRule,
  t: IsoDateTime,
  key: Id | undefined,
): Deck {
  return { ...updatedDeck(ex, d, rule, () => t, key), parentId, deletedAt: null, updatedAt: t };
}

/** An existing deck with name, look and settings of the file, as far as the rule allows it. */
function updatedDeck(
  ex: Deck,
  d: Deck,
  rule: StructureRule,
  stamp: () => IsoDateTime,
  key: Id | undefined,
): Deck {
  if (rule === 'merge') return mergeDeck(ex, d, stamp(), key);
  if (rule === 'never' || (rule === 'ifNewer' && !(d.updatedAt > ex.updatedAt))) return ex;
  const { color, icon, description, overrides, ...rest } = ex;
  void color;
  void icon;
  void description;
  void overrides;
  const next: Deck = {
    ...rest,
    name: d.name,
    ...(d.color !== undefined ? { color: d.color } : {}),
    ...(d.icon !== undefined ? { icon: d.icon } : {}),
    ...(d.description !== undefined ? { description: d.description } : {}),
    ...(d.overrides !== undefined ? { overrides: d.overrides } : {}),
  };
  if (stable(next) === stable(ex)) return ex;
  return { ...next, updatedAt: rule === 'ifNewer' ? d.updatedAt : stamp() };
}

/** Presets or sources to write: new ones, and existing live ones per rule; local ones otherwise stay. */
function takeNew<T extends Stored>(
  fromFile: readonly T[],
  local: readonly T[],
  rule: StructureRule,
  marks: boolean,
): T[] {
  if (rule === 'merge') return plan(fromFile, local, rule, marks).write;
  const byId = new Map(local.map((x) => [x.id, x]));
  const taken = fromFile.filter((x) => {
    const ex = byId.get(x.id);
    if (!ex) return true;
    if (ex.deletedAt !== null || rule === 'never') return false;
    if (stable(ex) === stable(x)) return false;
    return rule === 'always' || x.updatedAt > ex.updatedAt;
  });
  return marks ? taken.map(markRecord) : taken;
}

type Stored = {
  id: Id;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  deletedAt: IsoDateTime | null;
};
type Plan<T> = { write: T[]; created: number; updated: number; unchanged: number; stayed: T[] };

/**
 * Per-record decision for glossaries, entries, links and exams (ADR 0016 section 5, ADR 0019
 * section 9): new records are written, live local records follow the rule ('never' keeps them,
 * 'always' replaces changed ones, 'ifNewer' replaces if the file's record is newer, 'merge' if it
 * was not changed here), locally
 * deleted records stay deleted. `stayed` are the locally deleted ones.
 */
function plan<T extends Stored>(
  fromFile: readonly T[],
  local: readonly T[],
  rule: StructureRule,
  marks: boolean,
): Plan<T> {
  const mark = (x: T): T => (marks ? markRecord(x) : x);
  const byId = new Map(local.map((x) => [x.id, x]));
  const out: Plan<T> = { write: [], created: 0, updated: 0, unchanged: 0, stayed: [] };
  for (const x of fromFile) {
    const ex = byId.get(x.id);
    if (!ex) {
      out.write.push(mark(x));
      out.created++;
    } else if (ex.deletedAt !== null) {
      out.stayed.push(x);
    } else if (rule === 'merge') {
      const what = compareRecord(ex, x);
      if (what === 'take') out.write.push(mark(x));
      else if (what === 'mark' && marks) out.write.push(mark(ex));
      out[what === 'take' ? 'updated' : 'unchanged']++;
    } else if (rule === 'never' || sameContent(ex, x)) {
      out.unchanged++;
    } else if (rule === 'always' || x.updatedAt > ex.updatedAt) {
      out.write.push(mark(x));
      out.updated++;
    } else {
      out.unchanged++;
    }
  }
  return out;
}

/** Glossaries, entries, links, exams and day plans of the bundle, in one transaction. */
async function applyExtras(
  bundle: ImportBundle,
  w: ImportWriter,
  stamp: () => IsoDateTime,
  report: Required<ImportReport>,
  noteIdMap: ReadonlyMap<Id, Id>,
  replacedNotes: ReadonlySet<Id>,
  rule: StructureRule,
): Promise<void> {
  const batch: NonNullable<Parameters<ImportWriter['commit']>[0]> = {};

  // Glossaries: entries whose glossary is in neither the file nor the store get a new one.
  const entries = bundle.glossaryEntries ?? [];
  const fileGlossaries = bundle.glossaries ?? [];
  if (fileGlossaries.length + entries.length > 0) {
    const wanted = new Set([
      ...fileGlossaries.map((g) => g.id),
      ...entries.map((e) => e.glossaryId),
    ]);
    const localG = await w.findGlossaries([...wanted]);
    const known = new Set([...fileGlossaries.map((g) => g.id), ...localG.map((g) => g.id)]);
    const t = stamp();
    const made: Glossary[] = [];
    for (const id of new Set(entries.map((e) => e.glossaryId))) {
      if (known.has(id)) continue;
      made.push({
        id,
        name: bundle.fallbackGlossaryName ?? 'Import',
        createdAt: t,
        updatedAt: t,
        deletedAt: null,
      });
    }
    const gp = plan(fileGlossaries, localG, rule, !!bundle.package);
    const deletedG = new Set(localG.filter((g) => g.deletedAt !== null).map((g) => g.id));
    batch.glossaries = [...gp.write, ...made];
    report.glossaries.created += gp.created + made.length;
    report.glossaries.updated += gp.updated;
    const live = entries.filter((e) => !deletedG.has(e.glossaryId));
    report.glossaryEntries.skippedDeleted += entries.length - live.length;
    const ep = plan(
      live,
      await w.findGlossaryEntries(live.map((e) => e.id)),
      rule,
      !!bundle.package,
    );
    batch.glossaryEntries = ep.write;
    report.glossaryEntries.created += ep.created;
    report.glossaryEntries.updated += ep.updated;
    report.glossaryEntries.unchanged += ep.unchanged;
    report.glossaryEntries.skippedDeleted += ep.stayed.length;
  }

  // Links need a live source note; targets may be missing.
  const links = (bundle.links ?? []).map((l) => {
    const from = noteIdMap.get(l.fromNoteId);
    const to = l.to.noteId === undefined ? undefined : noteIdMap.get(l.to.noteId);
    return from === undefined && to === undefined
      ? l
      : {
          ...l,
          ...(from !== undefined ? { fromNoteId: from } : {}),
          ...(to !== undefined ? { to: { ...l.to, noteId: to } } : {}),
        };
  });
  if (links.length > 0) {
    const sources = await w.findNotes({
      externalIds: [],
      ids: [...new Set(links.map((l) => l.fromNoteId))],
    });
    const liveNotes = new Set(sources.filter((n) => n.deletedAt === null).map((n) => n.id));
    const usable = links.filter((l) => liveNotes.has(l.fromNoteId));
    report.links.discarded += links.length - usable.length;
    // Links went with their note, in a replaced deck they come back with it. Not tied to notes
    // revived in this run: an aborted one may have revived them already.
    const known = (await w.findLinks(usable.map((l) => l.id))).filter(
      (l) => l.deletedAt === null || !replacedNotes.has(l.fromNoteId),
    );
    const lp = plan(usable, known, rule, !!bundle.package);
    batch.links = lp.write;
    report.links.created += lp.created;
    report.links.updated += lp.updated;
    report.links.unchanged += lp.unchanged + lp.stayed.length;
  }

  // Records that the local schema would reject are dropped one by one, never as a partial import.
  const allExams = bundle.exams ?? [];
  const exams = allExams.filter((x) => ExamSchema.safeParse(x).success);
  report.exams.discarded += allExams.length - exams.length;
  if (exams.length > 0) {
    const xp = plan(exams, await w.findExams(exams.map((x) => x.id)), rule, false);
    batch.exams = xp.write;
    report.exams.created += xp.created;
    report.exams.updated += xp.updated;
  }

  // Day plans: one record per date. An existing live record of the date is the one to replace.
  const plans = bundle.dayPlans ?? [];
  if (plans.length > 0) {
    const local = await w.findDayPlans(plans.map((p) => p.date));
    const byDate = new Map<string, DayPlan[]>();
    for (const p of local) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
    const resolved: DayPlan[] = [];
    const mine: DayPlan[] = [];
    for (const p of plans) {
      const records = byDate.get(p.date) ?? [];
      const liveOnes = records
        .filter((r) => r.deletedAt === null)
        .sort((a, b) =>
          a.updatedAt === b.updatedAt ? (a.id < b.id ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1,
        );
      const target = liveOnes[0];
      if (target) {
        resolved.push(target);
        mine.push({ ...p, id: target.id });
      } else if (records.length === 0) {
        mine.push(p);
      }
    }
    const dp = plan(mine, resolved, rule, false);
    batch.dayPlans = dp.write;
    report.dayPlans.created += dp.created;
    report.dayPlans.updated += dp.updated;
  }

  for (const k of Object.keys(batch) as (keyof typeof batch)[]) {
    if ((batch[k] as unknown[]).length === 0) delete batch[k];
  }
  if (Object.keys(batch).length > 0)
    await w.commit({ ...batch, contentTimes: timesOf(bundle, batch) });
}
