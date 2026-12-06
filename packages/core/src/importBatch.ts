import { KarteiError } from './errors.js';
import type { ImportBatch } from './repository.js';
import {
  CardSchema,
  DeckSchema,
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
  if (batch.settings) out.settings = parseAll(UserSettingsSchema, [batch.settings], 'settings')[0]!;
  return out;
}
