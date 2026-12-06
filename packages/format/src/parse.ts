import { builtinCardTypes, type CardTypeDefinition } from '@kartei/card-types';
import type { z } from 'zod';
import { FormatError } from './errors.js';
import { migrateRaw, type RawPackage } from './migrate.js';
import { ContentSchema, type Content, type PackageNote } from './schema/content.js';
import { ManifestSchema, type Manifest } from './schema/manifest.js';
import { ProgressCardSchema, ProgressLogSchema } from './schema/progress.js';

export interface ParsedPackage {
  manifest: Manifest;
  content: Content;
  cards: z.infer<typeof ProgressCardSchema>[];
  logs: z.infer<typeof ProgressLogSchema>[];
}

function pathOf(path: PropertyKey[]): string {
  return path.map(String).join('.');
}

function parseWith<S extends z.ZodType>(schema: S, value: unknown, where: string): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  // Message only, never the offending value (it may be card content).
  throw new FormatError(
    'INVALID',
    `${where}: ${issue?.message ?? 'invalid'}`,
    `${where}${issue && issue.path.length > 0 ? '.' : ''}${issue ? pathOf(issue.path) : ''}`,
  );
}

/** Migrates and validates a raw package. Unknown fields are preserved on all records. */
export function parsePackage(raw: RawPackage): ParsedPackage {
  const migrated = migrateRaw(raw);
  const manifest = parseWith(ManifestSchema, migrated.manifest, 'manifest');
  const content = parseWith(ContentSchema, migrated.content, 'content');
  const cards = (migrated.cards ?? []).map((c, i) =>
    parseWith(ProgressCardSchema, c, `cards[${String(i)}]`),
  );
  const logs = (migrated.logs ?? []).map((l, i) =>
    parseWith(ProgressLogSchema, l, `logs[${String(i)}]`),
  );
  return { manifest, content, cards, logs };
}

const MEDIA_PATH = /^media\//;

/**
 * Validates `note.fields` against the card type's field schema. Missing non-text fields take the
 * type's defaults; an `image` given as a `media/...` path is allowed (ADR 0016 section 3).
 * Unknown types are valid (kept as is). Returns the paths of invalid fields, no values.
 */
export function checkNoteFields(
  note: Pick<PackageNote, 'type' | 'fields'>,
  types: readonly CardTypeDefinition<unknown>[] = builtinCardTypes(),
): string[] {
  const def = types.find((t) => t.id === note.type);
  if (!def) return [];
  const defaults = def.emptyFields() as Record<string, unknown>;
  // Text fields (empty string default) are content and stay required; flags, lists and
  // objects (for example `reverse`, `masks`) take the type's default when missing.
  const optionalDefaults = Object.fromEntries(
    Object.entries(defaults).filter(([, v]) => typeof v !== 'string'),
  );
  const merged: Record<string, unknown> = { ...optionalDefaults, ...note.fields };
  if (typeof merged['image'] === 'string' && MEDIA_PATH.test(merged['image'])) {
    merged['image'] = defaults['image'];
  }
  const r = def.fieldsSchema.safeParse(merged);
  return r.success ? [] : r.error.issues.map((i) => pathOf(i.path));
}
