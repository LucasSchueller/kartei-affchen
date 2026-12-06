import { PartialPresetSettingsSchema, TierSchema, UserSettingsSchema } from '@kartei/core';
import { z } from 'zod';
import { OptionalTimeSchema, PackageIdSchema, PackageSourceRefSchema } from './common.js';

const stamps = {
  createdAt: OptionalTimeSchema,
  updatedAt: OptionalTimeSchema,
  deletedAt: OptionalTimeSchema.nullable(),
};

export const PackageSourceSchema = z.looseObject({
  id: PackageIdSchema,
  short: z.string().min(1),
  title: z.string(),
  edition: z.string().optional(),
  year: z.number().int().optional(),
  pageOffset: z.number().int().optional(),
  version: z.string().optional(),
  license: z.string().optional(),
  ...stamps,
});

export const PackagePresetSchema = z.looseObject({
  id: PackageIdSchema,
  name: z.string().min(1),
  settings: PartialPresetSettingsSchema.default({}),
  ...stamps,
});

export const PackageDeckSchema = z.looseObject({
  id: PackageIdSchema,
  parentId: PackageIdSchema.nullable().default(null),
  name: z.string().min(1),
  color: z.string().optional(),
  icon: z.string().optional(),
  description: z.string().optional(),
  archived: z.boolean().default(false),
  presetId: PackageIdSchema.nullable().default(null),
  /** Overrides of the preset settings (`overrides` of the core deck). */
  settings: PartialPresetSettingsSchema.optional(),
  /** Missing: order in the array. */
  position: z.string().min(1).optional(),
  ...stamps,
});

export const PackageLinkSchema = z.looseObject({
  to: z.looseObject({
    noteId: PackageIdSchema.optional(),
    deckId: PackageIdSchema.optional(),
    tag: z.string().optional(),
  }),
  kind: z.string().min(1),
  note: z.string().optional(),
});

export const PackageNoteSchema = z.looseObject({
  id: PackageIdSchema,
  externalId: z.string().min(1).optional(),
  deckId: PackageIdSchema,
  type: z.string().min(1),
  /** Missing: current version of the type. */
  typeVersion: z.number().int().nonnegative().optional(),
  /** Checked against the card type's field schema by `checkNoteFields`. */
  fields: z.record(z.string(), z.unknown()),
  tags: z.array(z.string()).default([]),
  tier: TierSchema.default('kern'),
  sources: z.array(PackageSourceRefSchema).default([]),
  links: z.array(PackageLinkSchema).optional(),
  extra: z.string().optional(),
  annotation: z.string().optional(),
  license: z.string().optional(),
  ...stamps,
});

export const PackageMediaSchema = z.looseObject({
  id: PackageIdSchema,
  mime: z.string().min(1),
  hash: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  size: z.number().int().nonnegative().optional(),
  originalName: z.string().optional(),
  license: z.string().optional(),
  /** Path inside the zip, e.g. `media/<id>.webp`. */
  file: z.string().min(1),
});

/** Glossary and links are valid but not imported before M8 (ADR 0016 section 1). */
export const PackageGlossaryEntrySchema = z.looseObject({
  id: PackageIdSchema,
  term: z.string().min(1),
  short: z.string().optional(),
  sources: z.array(PackageSourceRefSchema).optional(),
});

/** `content.json`. */
export const ContentSchema = z.looseObject({
  sources: z.array(PackageSourceSchema).default([]),
  presets: z.array(PackagePresetSchema).default([]),
  decks: z.array(PackageDeckSchema).default([]),
  notes: z.array(PackageNoteSchema).default([]),
  media: z.array(PackageMediaSchema).default([]),
  glossary: z.array(PackageGlossaryEntrySchema).default([]),
  /** Backups only: `UserSettings` without `updatedAt`. */
  settings: UserSettingsSchema.omit({ updatedAt: true }).partial().optional(),
});
export type Content = z.infer<typeof ContentSchema>;
export type PackageNote = z.infer<typeof PackageNoteSchema>;
