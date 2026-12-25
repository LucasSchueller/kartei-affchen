import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { newId, resolveSettings, type Id, type KarteiStore } from '@kartei/core';
import {
  buildCsvBundle,
  csvDeckTarget,
  csvRecords,
  type CsvMapping,
  type CsvRow,
  type CsvRowIssue,
} from '@kartei/csv';
import { applyImport } from '@kartei/format';

/** Larger files are not a "simple list"; the whole file is held in memory. */
export const MAX_CSV_BYTES = 5 * 1024 * 1024;

export interface CsvImportInput {
  rows: readonly CsvRow[];
  mapping: CsvMapping;
  /** An existing deck, or the name of a new one. */
  target: { deckId: Id } | { newDeckName: string };
}

/** Numbers and line numbers only, never cell content. */
export interface CsvImportResult {
  created: number;
  updated: number;
  unchanged: number;
  /** Notes (or their decks) that were deleted here and stay deleted. */
  skippedDeleted: number;
  issues: CsvRowIssue[];
}

/**
 * Writes the rows through the import core (ADR 0021): all notes in one transaction, matched by
 * external id, so running the same file again adds nothing and keeps the learning state.
 */
export async function importCsv(
  store: KarteiStore,
  input: CsvImportInput,
): Promise<CsvImportResult> {
  const [user, decks, presets] = await Promise.all([
    store.settings.getUser(),
    store.decks.list(),
    store.presets.list(),
  ]);
  const target =
    'deckId' in input.target ? input.target : csvDeckTarget(decks, input.target.newDeckName, newId);
  const deckId = 'deckId' in target ? target.deckId : target.newDeck.id;
  const { records, issues } = csvRecords(input.rows, input.mapping, deckId);
  const existing = await store.importWriter.findNotes({
    externalIds: records.map((r) => r.externalId),
    ids: [],
  });
  const built = buildCsvBundle({
    records,
    // Nothing to import: do not leave an empty new deck behind.
    target: records.length === 0 ? { deckId } : target,
    decks,
    existing,
    now: new Date(),
  });
  const deckMap = new Map([...built.bundle.decks, ...decks].map((d) => [d.id, d]));
  const presetMap = new Map(presets.map((p) => [p.id, p]));
  const report = await applyImport(built.bundle, store.importWriter, {
    registry: createRegistry(builtinCardTypes()),
    dayFrame: {
      timezone: user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      dayStartHour: user.dayStartHour,
    },
    settingsFor: (id) => resolveSettings(id, deckMap, presetMap, user.defaultPresetId),
    batchSize: Math.max(1, built.bundle.notes.length),
  });
  return {
    created: report.notes.created,
    updated: report.notes.updated,
    unchanged: report.notes.unchanged,
    skippedDeleted: report.notes.skippedDeleted + report.notes.skippedDeckDeleted,
    issues: [...issues, ...built.issues].sort((a, b) => a.line - b.line),
  };
}
