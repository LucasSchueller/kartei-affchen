import {
  mapAnkiCollection,
  readAnkiPackage,
  readCrowdAnki,
  type AnkiCollection,
  type AnkiMappingStats,
  type MediaResolver,
  type ReadOptions,
} from '@kartei/anki';
import type { CardTypeRegistry } from '@kartei/card-types';
import {
  resolveSettings,
  type Clock,
  type Deck,
  type Preset,
  type Id,
  type KarteiStore,
  type PresetSettings,
} from '@kartei/core';
import {
  applyImport,
  countBundleCards,
  DEFAULT_UPDATE,
  locatePackage,
  noteRef,
  packageScope,
  planReplace,
  relocateBundle,
  remapBundle,
  type ApplyImportOptions,
  type ImportBundle,
  type ReplacePlan,
} from '@kartei/format';
import { ImportFlowError } from './errors';
import { readLernpaketBundle, type LernpaketMediaStats } from './lernpaket';
import {
  browserMediaResolverDeps,
  createAnkiMediaResolver,
  nameCandidates,
  type MediaResolverDeps,
  type MediaResolverStats,
} from './mediaResolver';
import {
  ANKI_PARENT_DECK_NAME,
  type ImportAnalysis,
  type ImportFormat,
  type ImportHint,
  type ImportOptions,
  type ImportProgressMessage,
  type ImportRunReport,
} from './protocol';
import { availableBytes, neededBytes, requestPersistence, type StorageEnv } from './space';

/*
 * The import flow without worker plumbing (ADR 0015 section 10, plan M4 F11): detect the file,
 * read, map, write in blocks. `worker.ts` wires it to messages; tests call it directly.
 */

/** Everything the flow takes from outside. */
export interface FlowEnv {
  /** Needed for `runImport`; the analysis never touches the database. */
  store?: KarteiStore | undefined;
  registry: CardTypeRegistry;
  /** sql.js options; in the worker they point at the bundled WASM file. */
  readOptions?: ReadOptions;
  mediaDeps?: MediaResolverDeps;
  storage?: StorageEnv;
  now?: Clock;
  /** IANA zone for the study day when the user has none set; default: the browser's. */
  timezone?: string;
  /** Notes per transaction, default 100. */
  batchSize?: number;
  signal?: AbortSignal;
  onProgress?(p: ImportProgressMessage): void;
}

/** Format by file name; the content is checked by the reader (`.lernpaket` through its manifest). */
export function detectFormat(name: string): {
  format: ImportFormat;
  container?: 'apkg' | 'colpkg' | 'crowdanki';
} {
  const ext = /\.([^.]+)$/.exec(name.toLowerCase())?.[1];
  if (ext === 'apkg' || ext === 'colpkg') return { format: 'anki', container: ext };
  // A zipped CrowdAnki folder; it goes the same way as an Anki file.
  if (ext === 'zip') return { format: 'anki', container: 'crowdanki' };
  if (ext === 'lernpaket') return { format: 'lernpaket' };
  throw new ImportFlowError('unsupported_format');
}

const phase = (env: FlowEnv, p: ImportProgressMessage['phase'], done = 0, total = 1): void =>
  env.onProgress?.({ phase: p, done, total });

async function readAnki(
  file: Blob,
  container: 'apkg' | 'colpkg' | 'crowdanki',
  env: FlowEnv,
): Promise<AnkiCollection> {
  phase(env, 'read', 0, 1);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    // a file that vanished or cannot be read (permissions, storage pressure)
    throw new ImportFlowError('unreadable');
  }
  const collection =
    container === 'crowdanki'
      ? await readCrowdAnki(bytes, env.readOptions)
      : await readAnkiPackage(bytes, { ...env.readOptions, container });
  phase(env, 'read', 1, 1);
  return collection;
}

const ANALYSIS_IMAGE_EDGE = 1000;

/** A resolver that stores nothing: a name counts as found if the collection has the file. */
function dryResolver(collection: AnkiCollection): MediaResolver {
  const names = new Set(collection.media.names());
  return {
    resolve(name) {
      const found = nameCandidates(name).find((n) => names.has(n));
      return Promise.resolve(
        found && !/\.svg$/i.test(found)
          ? // a placeholder size: the analysis only counts, decoding every image would cost the
            // time and memory the import needs (image occlusion needs some size to map at all)
            {
              mediaId: `analysis:${found}`,
              mime: /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(found)
                ? 'image/analysis'
                : 'application/octet-stream',
              width: ANALYSIS_IMAGE_EDGE,
              height: ANALYSIS_IMAGE_EDGE,
              originalWidth: ANALYSIS_IMAGE_EDGE,
              originalHeight: ANALYSIS_IMAGE_EDGE,
            }
          : null,
      );
    },
  };
}

function hintsOf(s: AnkiMappingStats): ImportHint[] {
  const all: ImportHint[] = [
    { code: 'unknownNotetype', count: s.notes.skippedNoNotetype },
    { code: 'fallbackNotes', count: s.notes.fallback },
    { code: 'imageOcclusionFallback', count: s.io.fallback },
    { code: 'imageOcclusionShapesLeftOut', count: s.io.unsupportedShapes + s.io.textSkipped },
    { code: 'skippedNoCards', count: s.notes.skippedNoCards },
    { code: 'skippedError', count: s.notes.skippedError },
    { code: 'mediaMissing', count: s.media.missing },
    { code: 'mediaSvg', count: s.media.svg },
    { code: 'stateWithoutHistory', count: s.cards.stateWithoutHistory },
    { code: 'formattingSimplified', count: s.html.color + s.html.font + s.html.underline },
  ];
  return all.filter((h) => h.count > 0);
}

function lernpaketHints(b: ImportBundle, m: LernpaketMediaStats | undefined): ImportHint[] {
  const discarded = m
    ? m.discardedHash + m.discardedType + m.discardedMissing + m.pathsDiscarded
    : 0;
  const unsupported = Object.values(b.unsupported).reduce((n, x) => n + x, 0);
  return [
    { code: 'mediaDiscarded' as const, count: discarded },
    { code: 'unsupportedContent' as const, count: unsupported },
  ].filter((h) => h.count > 0);
}

const countLogs = (b: ImportBundle): number =>
  b.notes.reduce((n, x) => n + (x.logs?.length ?? 0), 0);

/** A file read and mapped: what `applyImport` takes plus the numbers for the report. */
interface Loaded {
  format: ImportFormat;
  bundle: ImportBundle;
  anki?: AnkiMappingStats;
  lernpaketMedia?: LernpaketMediaStats;
  media(): MediaResolverStats | undefined;
}

/** Detects, reads and maps; with `write` the media are stored, without it nothing is. */
async function load(
  file: Blob,
  name: string,
  env: FlowEnv,
  write: { store: KarteiStore; options: ImportOptions } | null,
): Promise<Loaded> {
  const detected = detectFormat(name);
  if (detected.format === 'lernpaket') {
    phase(env, 'read', 0, 1);
    const read = await readLernpaketBundle(file, {
      store: write?.store ?? null,
      registry: env.registry,
      ...(write?.options.fallbackGlossaryName
        ? { fallbackGlossaryName: write.options.fallbackGlossaryName }
        : {}),
      ...(env.mediaDeps ? { ingestDeps: env.mediaDeps } : {}),
      ...(env.signal ? { signal: env.signal } : {}),
    });
    phase(env, 'read', 1, 1);
    return {
      format: 'lernpaket',
      bundle: read.bundle,
      lernpaketMedia: read.media,
      media: () => undefined,
    };
  }
  const collection = await readAnki(file, detected.container ?? 'apkg', env);
  const now = env.now ?? (() => new Date());
  if (!write) {
    phase(env, 'analyse');
    const { bundle, stats } = await mapAnkiCollection(collection, {
      media: dryResolver(collection),
      now,
    });
    return { format: 'anki', bundle, anki: stats, media: () => undefined };
  }
  phase(env, 'media');
  const resolver = createAnkiMediaResolver(
    collection.media,
    write.store,
    env.mediaDeps ?? browserMediaResolverDeps(),
  );
  phase(env, 'analyse');
  const { bundle, stats } = await mapAnkiCollection(collection, {
    media: resolver,
    now,
    ...(write.options.underParentDeck ? { rootDeck: { name: ANKI_PARENT_DECK_NAME } } : {}),
  });
  return { format: 'anki', bundle, anki: stats, media: () => resolver.stats() };
}

/**
 * Reads and maps the file without writing anything: counts, hints and the free space. Fatal read
 * errors throw (`toImportErrorCode` turns them into codes).
 */
export async function analyseFile(file: Blob, name: string, env: FlowEnv): Promise<ImportAnalysis> {
  detectFormat(name);
  const space = {
    neededBytes: neededBytes(file.size),
    availableBytes: await availableBytes(env.storage ?? {}),
  };
  const { format, bundle, anki, lernpaketMedia } = await load(file, name, env, null);
  phase(env, 'finish');
  return {
    format,
    ...(format === 'lernpaket' ? { kind: bundle.kind } : {}),
    counts: {
      notes: bundle.notes.length,
      cards: anki ? anki.cards.mapped : countBundleCards(bundle.notes, env.registry),
      logs: countLogs(bundle),
      media: anki
        ? anki.media.resolved
        : (lernpaketMedia?.stored ?? 0) + (lernpaketMedia?.pathsResolved ?? 0),
      decks: bundle.decks.length,
      ...(format === 'lernpaket'
        ? {
            sources: bundle.sources.length,
            glossaryEntries: bundle.glossaryEntries?.length ?? 0,
          }
        : {}),
    },
    hints: anki ? hintsOf(anki) : lernpaketHints(bundle, lernpaketMedia),
    ...(anki ? { anki } : {}),
    space,
    ...(bundle.notes.length > 0
      ? {
          contents: {
            decks: bundle.decks,
            presets: bundle.presets,
            notes: bundle.notes.map(noteRef),
            ...(bundle.lostNotes ? { lostNotes: bundle.lostNotes } : {}),
            ...(bundle.package
              ? {
                  offer: {
                    package: bundle.package,
                    notes: bundle.notes.map((n) => ({ ...noteRef(n), note: n.note })),
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

/** Effective preset settings per deck, counting decks and presets the bundle brings along. */
function settingsLookup(
  local: { decks: Deck[]; presets: Preset[] },
  bundle: ImportBundle,
  defaultPresetId: Id | null,
): (deckId: Id) => PresetSettings {
  const decks = new Map<Id, Deck>(bundle.decks.map((d) => [d.id, d]));
  for (const d of local.decks) decks.set(d.id, d);
  const presets = new Map<Id, Preset>(bundle.presets.map((p) => [p.id, p]));
  for (const p of local.presets) presets.set(p.id, p);
  const memo = new Map<Id, PresetSettings>();
  return (deckId) => {
    let s = memo.get(deckId);
    if (!s) {
      s = resolveSettings(deckId, decks, presets, defaultPresetId);
      memo.set(deckId, s);
    }
    return s;
  };
}

/**
 * Imports the file in blocks of 100 notes, one transaction each. An abort through `env.signal`
 * stops between blocks and still returns a report (`aborted: true`); running the same file again
 * continues, because everything is idempotent (ADR 0016 section 5). The report is also kept in
 * `meta` as the last report.
 */
export async function runImport(
  file: Blob,
  name: string,
  chosen: ImportOptions,
  env: FlowEnv,
): Promise<ImportRunReport> {
  const replaceDeckId = chosen.replaceDeckId;
  // replacing a deck means: the file wins, and its decks go nowhere else
  const options: ImportOptions =
    replaceDeckId === undefined
      ? chosen
      : { ...chosen, keepLocalChanges: false, underParentDeck: false };
  const store = env.store;
  if (!store) throw new ImportFlowError('storage_unavailable');
  detectFormat(name);

  await requestPersistence(env.storage ?? {});
  const free = await availableBytes(env.storage ?? {});
  if (free !== null && free < neededBytes(file.size)) throw new ImportFlowError('not_enough_space');

  const loaded = await load(file, name, env, { store, options });
  // Anki: "keep local changes" is the mapping's own rule `ifSourceChanged`; off means the file
  // always wins. A backup keeps the rule of the reader, a shared package is merged below.
  let bundle: ImportBundle =
    options.keepLocalChanges || loaded.format !== 'anki'
      ? loaded.bundle
      : { ...loaded.bundle, notes: loaded.bundle.notes.map((n) => ({ ...n, update: 'always' })) };

  const now = env.now ?? (() => new Date());
  const [user, decks, presets] = await Promise.all([
    store.settings.getUser(),
    store.decks.list(),
    store.presets.list(),
  ]);
  let replace: ReplacePlan | null = null;
  if (replaceDeckId !== undefined) {
    // a backup is merged, never laid over a single deck (ADR 0016 section 6)
    if (loaded.format === 'lernpaket' && bundle.kind === 'backup')
      throw new ImportFlowError('validation');
    const plan = planReplace(bundle.decks, decks, replaceDeckId);
    if (!plan) throw new ImportFlowError('gone');
    replace = { ...plan, settings: options.replaceSettings ?? 'keep' };
    bundle = remapBundle(
      bundle,
      replace,
      { decks, presets, defaultPresetId: user.defaultPresetId },
      replaceDeckId,
    );
  }
  let update: ApplyImportOptions['update'];
  if (loaded.format === 'lernpaket' && bundle.kind === 'share' && !replace) {
    // a newer version of a package: what was changed here stays (ADR 0032)
    if (bundle.package)
      bundle = relocateBundle(
        bundle,
        await locatePackage(
          { decks: bundle.decks, notes: bundle.notes.map(noteRef), package: bundle.package },
          decks,
          store.importWriter,
        ),
      );
    bundle = {
      ...bundle,
      structureUpdate: 'merge',
      notes: bundle.notes.map((n) => ({ ...n, update: 'merge' })),
    };
    update = {
      ...(options.update ?? DEFAULT_UPDATE),
      scope: packageScope(bundle.decks, decks),
    };
  }
  // settings of a backup only into an empty database (ADR 0016 section 6): no live decks and no notes
  const applySettings =
    bundle.kind === 'backup' &&
    !!bundle.settings &&
    decks.length === 0 &&
    (await store.exportReader.pageNotes(null, 1)).length === 0;
  const timezone =
    user.timezone ?? env.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { updatedNoteIds, ...report } = await applyImport(bundle, store.importWriter, {
    dayFrame: { timezone, dayStartHour: user.dayStartHour },
    registry: env.registry,
    settingsFor: settingsLookup({ decks, presets }, bundle, user.defaultPresetId),
    now,
    applySettings,
    ...(replace ? { replace } : {}),
    ...(update ? { update } : {}),
    ...(options.restoreDeleted
      ? {
          restore: {
            progress: options.restoreDeleted,
            deviceId: await store.settings.getDeviceId(),
          },
        }
      : {}),
    ...(env.batchSize === undefined ? {} : { batchSize: env.batchSize }),
    ...(env.signal ? { signal: env.signal } : {}),
    onProgress: (p) => env.onProgress?.({ phase: 'notes', done: p.done, total: p.total }),
  });
  phase(env, 'finish');
  const media = loaded.media();
  const result: ImportRunReport = {
    at: now().toISOString(),
    format: loaded.format,
    report: { ...report, updatedNotes: updatedNoteIds.length },
    ...(loaded.anki ? { anki: loaded.anki } : {}),
    ...(media ? { media } : {}),
    ...(loaded.lernpaketMedia ? { lernpaketMedia: loaded.lernpaketMedia } : {}),
    ...(applySettings ? { settingsApplied: true } : {}),
  };
  // Everything is written by now: a report that cannot be kept must not look like a failed import.
  await store.settings.setLastImportReport({ ...result }).then(
    () => true,
    () => false,
  );
  return result;
}
