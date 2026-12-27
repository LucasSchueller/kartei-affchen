import {
  cardIdFor,
  positionBetween,
  type Card,
  type CardSpec,
  type Clock,
  type DayPlan,
  type Deck,
  type Glossary,
  type Id,
  type ImportWriter,
  type IsoDateTime,
  type Note,
  type PresetSettings,
  type ReviewLog,
  DEFAULT_USER_SETTINGS,
  ExamSchema,
} from '@kartei/core';
import {
  compareLogs,
  initialSchedule,
  recomputeSchedule,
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
  NoteImportMeta,
} from './bundle.js';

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
}

interface Block {
  decks: Deck[];
  notes: Note[];
  cards: Card[];
  logs: ReviewLog[];
}

interface Ctx {
  found: Note[];
  localNotes: Note[];
  cardsByNote: Map<Id, Card[]>;
  decks: Map<Id, Deck>;
  block: Block;
  counters: Counters;
  nextPosition(fromFile?: string): string;
}

type Counters = Pick<ImportReport, 'notes' | 'cards' | 'logs' | 'updatedNoteIds'>;

function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>)
            .filter(([, y]) => y !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : x,
  );
}

type NoteLike = Pick<Note, 'type' | 'typeVersion' | 'fields' | 'tags' | 'tier' | 'sources'> & {
  license?: string | undefined;
  extra?: string | undefined;
};

/** Content a re-import may replace. `annotation` is the user's own and never overwritten. */
function contentKey(n: NoteLike): string {
  return stable([n.type, n.typeVersion, n.fields, n.tags, n.tier, n.sources, n.license, n.extra]);
}

function importMeta(n: object): NoteImportMeta | undefined {
  const m = (n as { import?: unknown }).import;
  return m && typeof m === 'object' ? m : undefined;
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
  const head = await prepareDecks(bundle, w, stamp, report);
  if (o.applySettings && bundle.settings) {
    head.settings = {
      ...DEFAULT_USER_SETTINGS,
      ...bundle.settings,
      updatedAt: stamp(),
    };
  }
  const rule = bundle.structureUpdate ?? 'never';
  const presets = takeNew(
    bundle.presets,
    await w.findPresets(bundle.presets.map((p) => p.id)),
    rule,
  );
  const sources = takeNew(
    bundle.sources,
    await w.findSources(bundle.sources.map((p) => p.id)),
    rule,
  );
  if (presets.length > 0) head.presets = presets;
  if (sources.length > 0) head.sources = sources;
  if (Object.keys(head).length > 0) await w.commit(head);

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

  const total = bundle.notes.length;
  for (let start = 0; start < total; start += batchSize) {
    if (o.signal?.aborted) {
      report.aborted = true;
      return report;
    }
    const slice = bundle.notes.slice(start, start + batchSize);
    const block: Block = { decks: [], notes: [], cards: [], logs: [] };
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
    };
    const found = await w.findNotes({
      externalIds: slice.flatMap((b) =>
        b.note.externalId === undefined ? [] : [b.note.externalId],
      ),
      ids: slice.flatMap((b) => (b.partOf === undefined ? [b.note.id] : [b.note.id, b.partOf])),
    });
    const localNotes = found.filter((n) => n.deletedAt === null);
    const cardsByNote = new Map<Id, Card[]>();
    for (const c of await w.listCardsByNotes(localNotes.map((n) => n.id))) {
      cardsByNote.set(c.noteId, [...(cardsByNote.get(c.noteId) ?? []), c]);
    }
    const decks = new Map<Id, Deck>();
    for (const d of await w.findDecks([...new Set(slice.map((b) => b.note.deckId))])) {
      decks.set(d.id, d);
    }

    for (const bn of slice) {
      await processNote(bn, {
        found,
        localNotes,
        cardsByNote,
        decks,
        block,
        counters,
        nextPosition,
      });
    }

    if (block.notes.length + block.cards.length + block.logs.length + block.decks.length > 0) {
      await w.commit({
        decks: block.decks,
        notes: block.notes,
        cards: block.cards,
        logs: block.logs,
      });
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
    for (const k of ['created', 'restored', 'removed'] as const)
      report.cards[k] += counters.cards[k];
    for (const k of ['added', 'existing', 'discarded'] as const) report.logs[k] += counters.logs[k];
    report.updatedNoteIds.push(...counters.updatedNoteIds);
    o.onProgress?.({ phase: 'notes', done: Math.min(start + batchSize, total), total });
  }
  if (o.signal?.aborted) return { ...report, aborted: true };
  await applyExtras(bundle, w, stamp, report, noteIdMap);
  return report;

  async function processNote(bn: BundleNote, ctx: Ctx): Promise<void> {
    const input = bn.note;
    const ext = input.externalId;
    const live = ctx.localNotes;
    const local =
      (ext === undefined ? undefined : live.find((n) => n.externalId === ext)) ??
      live.find((n) => n.id === input.id);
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
    if (whole && !wholeIsPart) {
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
      const note: Note = {
        ...input,
        ...(bn.update === 'ifSourceChanged' ? { import: { ...meta, importedAt: t } } : {}),
        createdAt: bn.update === 'ifSourceChanged' ? t : (input.createdAt ?? t),
        updatedAt: bn.update === 'ifSourceChanged' ? t : (input.updatedAt ?? input.createdAt ?? t),
        deletedAt: null,
      };
      ctx.block.notes.push(note);
      c.notes.created++;
      await reconcileCards(bn, note, undefined, specsOfFile, false, ctx);
      return;
    }

    // Existing note: decide whether the content changes.
    const inputUpdated = input.updatedAt ?? input.createdAt ?? '';
    let next: Note = local;
    let contentChanged = false;
    let conflict = false;
    /** Edited locally: only highlights are added, everything else stays. */
    let adopted: Pick<Note, 'fields' | 'extra'> | undefined;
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
    } else if (bn.update === 'always') {
      contentChanged = !sameContent;
    } else if (bn.update === 'ifNewer') {
      contentChanged = !sameContent && inputUpdated > local.updatedAt;
    } else {
      const theirs = importMeta(input)?.ankiModified;
      const mine = importMeta(local);
      if (theirs !== mine?.ankiModified) {
        if (mine?.importedAt !== undefined && local.updatedAt === mine.importedAt) {
          contentChanged = true;
        } else conflict = true;
      } else if (
        (importMeta(input)?.converter ?? 1) > (mine?.converter ?? 1) &&
        local.type === input.type &&
        !sameContent
      ) {
        // Same source, better conversion.
        if (mine?.importedAt !== undefined && local.updatedAt === mine.importedAt) {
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
      const { license, extra, ...rest } = local as Note & { license?: string; extra?: string };
      void license;
      void extra;
      next = {
        ...rest,
        type: input.type,
        typeVersion: input.typeVersion,
        fields: input.fields,
        tags: input.tags,
        tier: input.tier,
        sources: input.sources,
        ...(input.license !== undefined ? { license: input.license } : {}),
        ...(input.extra !== undefined ? { extra: input.extra } : {}),
        ...(bn.update === 'ifSourceChanged'
          ? { import: { ...importMeta(input), importedAt: t } }
          : importMeta(input)
            ? { import: importMeta(input) }
            : {}),
        updatedAt: bn.update === 'ifNewer' ? inputUpdated : t,
      };
      ctx.block.notes.push(next);
      c.notes.updated++;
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
      ctx.block.notes.push(next);
      if (adopted) {
        c.notes.updated++;
        c.updatedNoteIds.push(local.id);
      } else c.notes.unchanged++;
    } else if (conflict) {
      c.notes.conflicts++;
    } else {
      c.notes.unchanged++;
    }

    const desired = specsFor(o.registry, next, bn.cards);
    const fileNewer =
      bn.update === 'ifNewer' &&
      bundle.kind !== 'share' &&
      inputUpdated > local.updatedAt &&
      (bn.cards?.length ?? 0) > 0;
    await reconcileCards(bn, next, ctx.cardsByNote.get(local.id) ?? [], desired, fileNewer, ctx);
  }

  async function reconcileCards(
    bn: BundleNote,
    note: Note,
    existing: readonly Card[] | undefined,
    desired: CardSpec[] | null,
    takeFileValues: boolean,
    ctx: Ctx,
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
    const stored =
      incoming.size > 0 ? await w.listLogsByCards([...incoming.keys()]) : ([] as ReviewLog[]);
    // A log id that exists for another card must not count for this one (ids are global).
    const storedIds = new Set(stored.map((l) => l.id));
    const foreign = new Set(
      incoming.size > 0
        ? await w.findLogIds(
            [...incoming.values()].flat().flatMap((l) => (storedIds.has(l.id) ? [] : [l.id])),
          )
        : [],
    );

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
        card = {
          id,
          noteId,
          ordinal,
          position: ctx.nextPosition(fc?.position),
          schedule: fc?.schedule ?? initialSchedule(),
          suspended: fc?.suspended ?? false,
          ...(fc?.buriedUntil !== undefined ? { buriedUntil: fc.buriedUntil } : {}),
          ...(fc?.flags !== undefined ? { flags: fc.flags } : {}),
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
          };
        }
        if (next !== ex) card = { ...next, updatedAt: stamp() };
      }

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

/** Decks of the bundle: new ones as given, existing ones keep parent and position. */
async function prepareDecks(
  bundle: ImportBundle,
  w: ImportWriter,
  stamp: () => IsoDateTime,
  report: ImportReport,
): Promise<NonNullable<Parameters<ImportWriter['commit']>[0]>> {
  const head: NonNullable<Parameters<ImportWriter['commit']>[0]> = {};
  if (bundle.decks.length === 0) return head;
  const existing = new Map(
    (await w.findDecks(bundle.decks.map((d) => d.id))).map((d) => [d.id, d]),
  );
  const rule = bundle.structureUpdate ?? 'never';
  const out: Deck[] = [];
  for (const d of bundle.decks) {
    const ex = existing.get(d.id);
    if (!ex) {
      out.push(d);
      report.decks.created++;
      continue;
    }
    if (ex.deletedAt !== null || rule === 'never') continue;
    if (rule === 'ifNewer' && !(d.updatedAt > ex.updatedAt)) continue;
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
    if (stable(next) === stable(ex)) continue;
    out.push({ ...next, updatedAt: rule === 'ifNewer' ? d.updatedAt : stamp() });
    report.decks.updated++;
  }
  if (out.length > 0) head.decks = out;
  return head;
}

/** Presets or sources to write: new ones, and existing live ones per rule; local ones otherwise stay. */
function takeNew<T extends { id: Id; updatedAt: IsoDateTime; deletedAt: IsoDateTime | null }>(
  fromFile: readonly T[],
  local: readonly T[],
  rule: 'never' | 'always' | 'ifNewer',
): T[] {
  const byId = new Map(local.map((x) => [x.id, x]));
  return fromFile.filter((x) => {
    const ex = byId.get(x.id);
    if (!ex) return true;
    if (ex.deletedAt !== null || rule === 'never') return false;
    if (stable(ex) === stable(x)) return false;
    return rule === 'always' || x.updatedAt > ex.updatedAt;
  });
}

type Plan<T> = { write: T[]; created: number; updated: number; unchanged: number; stayed: T[] };

/** Timestamps never count as a content change. */
function sameContent(a: object, b: object): boolean {
  const strip = (x: object): object => {
    const { createdAt, updatedAt, deletedAt, ...rest } = x as Record<string, unknown>;
    void createdAt;
    void updatedAt;
    void deletedAt;
    return rest;
  };
  return stable(strip(a)) === stable(strip(b));
}

/**
 * Per-record decision for glossaries, entries, links and exams (ADR 0016 section 5, ADR 0019
 * section 9): new records are written, live local records follow the rule ('never' keeps them,
 * 'always' replaces changed ones, 'ifNewer' replaces if the file's record is newer), locally
 * deleted records stay deleted. `stayed` are the locally deleted ones.
 */
function plan<T extends { id: Id; updatedAt: IsoDateTime; deletedAt: IsoDateTime | null }>(
  fromFile: readonly T[],
  local: readonly T[],
  rule: 'never' | 'always' | 'ifNewer',
): Plan<T> {
  const byId = new Map(local.map((x) => [x.id, x]));
  const out: Plan<T> = { write: [], created: 0, updated: 0, unchanged: 0, stayed: [] };
  for (const x of fromFile) {
    const ex = byId.get(x.id);
    if (!ex) {
      out.write.push(x);
      out.created++;
    } else if (ex.deletedAt !== null) {
      out.stayed.push(x);
    } else if (rule === 'never' || sameContent(ex, x)) {
      out.unchanged++;
    } else if (rule === 'always' || x.updatedAt > ex.updatedAt) {
      out.write.push(x);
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
): Promise<void> {
  const rule = bundle.structureUpdate ?? 'never';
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
    const gp = plan(fileGlossaries, localG, rule);
    const deletedG = new Set(localG.filter((g) => g.deletedAt !== null).map((g) => g.id));
    batch.glossaries = [...gp.write, ...made];
    report.glossaries.created += gp.created + made.length;
    report.glossaries.updated += gp.updated;
    const live = entries.filter((e) => !deletedG.has(e.glossaryId));
    report.glossaryEntries.skippedDeleted += entries.length - live.length;
    const ep = plan(live, await w.findGlossaryEntries(live.map((e) => e.id)), rule);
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
    const lp = plan(usable, await w.findLinks(usable.map((l) => l.id)), rule);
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
    const xp = plan(exams, await w.findExams(exams.map((x) => x.id)), rule);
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
    const dp = plan(mine, resolved, rule);
    batch.dayPlans = dp.write;
    report.dayPlans.created += dp.created;
    report.dayPlans.updated += dp.updated;
  }

  for (const k of Object.keys(batch) as (keyof typeof batch)[]) {
    if ((batch[k] as unknown[]).length === 0) delete batch[k];
  }
  if (Object.keys(batch).length > 0) await w.commit(batch);
}
