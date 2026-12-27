import { KarteiError } from './errors.js';
import type { ImportBatch } from './repository.js';
import type { Id, IsoDateTime } from './schema/common.js';
import {
  CardSchema,
  DayPlanSchema,
  DeckSchema,
  ExamSchema,
  GlossaryEntrySchema,
  GlossarySchema,
  LinkSchema,
  NoteSchema,
  PresetSchema,
  ReviewLogSchema,
  SourceSchema,
  UserSettingsSchema,
} from './schema/entities.js';

interface Parser<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false; error: unknown };
}

function parseAll<T>(schema: Parser<T>, items: readonly unknown[], entity: string): T[] {
  return items.map((item) => {
    const r = schema.safeParse(item);
    if (r.success) return r.data;
    const issues = (r.error as { issues?: readonly { path?: readonly unknown[] }[] }).issues ?? [];
    // never the issues themselves: they may quote card content
    throw new KarteiError('validation', 'import record is invalid', {
      details: { entity, issues: issues.length },
    });
  });
}

/**
 * Validates every record of an import batch with the core schemas and returns the parsed batch.
 * Throws `KarteiError('validation')` (details: entity and issue count, never content) on the
 * first invalid record. Shared by all `ImportWriter` implementations, so nothing is written
 * when one record is bad.
 */
export function parseImportBatch(batch: ImportBatch): ImportBatch {
  const out: ImportBatch = {};
  if (batch.presets) out.presets = parseAll(PresetSchema, batch.presets, 'preset');
  if (batch.sources) out.sources = parseAll(SourceSchema, batch.sources, 'source');
  if (batch.decks) out.decks = parseAll(DeckSchema, batch.decks, 'deck');
  if (batch.notes) out.notes = parseAll(NoteSchema, batch.notes, 'note');
  if (batch.cards) out.cards = parseAll(CardSchema, batch.cards, 'card');
  if (batch.logs) out.logs = parseAll(ReviewLogSchema, batch.logs, 'log');
  if (batch.glossaries) out.glossaries = parseAll(GlossarySchema, batch.glossaries, 'glossary');
  if (batch.glossaryEntries)
    out.glossaryEntries = parseAll(GlossaryEntrySchema, batch.glossaryEntries, 'glossaryEntry');
  if (batch.links) out.links = parseAll(LinkSchema, batch.links, 'link');
  if (batch.exams) out.exams = parseAll(ExamSchema, batch.exams, 'exam');
  if (batch.dayPlans) out.dayPlans = parseAll(DayPlanSchema, batch.dayPlans, 'dayPlan');
  if (batch.settings) out.settings = parseAll(UserSettingsSchema, [batch.settings], 'settings')[0]!;
  if (batch.contentTimes) out.contentTimes = batch.contentTimes;
  return out;
}

/** The `contentTime` argument of `stampRecord` for one record of an import batch. */
export function contentTimeOf(batch: ImportBatch, id: Id): IsoDateTime | null | undefined {
  if (!batch.contentTimes) return undefined;
  return Object.hasOwn(batch.contentTimes, id) ? batch.contentTimes[id] : null;
}

/**
 * Checks the record behind `SettingsRepository.setLastImportReport`: a plain object that survives
 * a JSON round trip (the Dexie and memory stores must return the same thing). Throws
 * `KarteiError('validation')` otherwise.
 */
export function parseImportReportRecord(report: unknown): Record<string, unknown> {
  const plain =
    typeof report === 'object' &&
    report !== null &&
    !Array.isArray(report) &&
    Object.getPrototypeOf(report) === Object.prototype;
  if (!plain) throw new KarteiError('validation', 'import report must be a plain object');
  let copy: unknown;
  try {
    copy = JSON.parse(JSON.stringify(report));
  } catch (cause) {
    throw new KarteiError('validation', 'import report is not JSON', { cause });
  }
  return copy as Record<string, unknown>;
}
