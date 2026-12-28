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
  /** Web address of the work; only shown as a link after `webUrl` accepted it. */
  url: z.string().optional(),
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

export const PackageGlossarySchema = z.looseObject({
  id: PackageIdSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  defaultSourceId: PackageIdSchema.optional(),
  ...stamps,
});

/** Glossary entry (ADR 0019 section 9). Without `glossaryId` it belongs to the fallback glossary. */
export const PackageGlossaryEntrySchema = z.looseObject({
  id: PackageIdSchema,
  glossaryId: PackageIdSchema.optional(),
  term: z.string().min(1),
  synonyms: z.array(z.string()).optional(),
  latin: z.string().optional(),
  short: z.string().optional(),
  long: z.string().optional(),
  sources: z.array(PackageSourceRefSchema).optional(),
  /** Id of a medium in `media`. */
  image: PackageIdSchema.optional(),
  ...stamps,
});

/** Link with its own id (top level of `content.json`), idempotent over `id`. */
export const PackageLinkRecordSchema = z.looseObject({
  id: PackageIdSchema,
  fromNoteId: PackageIdSchema,
  ...PackageLinkSchema.shape,
  ...stamps,
});

/** Backups only. */
export const PackageExamSchema = z.looseObject({
  id: PackageIdSchema,
  name: z.string().min(1),
  date: z.string().min(1),
  scope: z.looseObject({
    deckIds: z.array(PackageIdSchema).default([]),
    tags: z.array(z.string()).optional(),
    query: z.string().optional(),
  }),
  targetRetention: z.number(),
  shortTerm: z.boolean().optional(),
  ...stamps,
});

/** Backups only; one record per date, identified by `date`. */
export const PackageDayPlanSchema = z.looseObject({
  id: PackageIdSchema.optional(),
  date: z.string().min(1),
  kind: z.string().min(1),
  minutes: z.number().nonnegative().nullable(),
  ...stamps,
});

/** Question or finding of a learner on one card, written by the app's export (ADR 0030). */
export const PackageFeedbackSchema = z.looseObject({
  noteId: PackageIdSchema,
  cardId: z.uuid(),
  /** Which card of the note, e.g. `fwd` or `c2`. */
  cardKey: z.string().optional(),
  text: z.string().min(1),
});
export type PackageFeedback = z.infer<typeof PackageFeedbackSchema>;

/** `content.json`. */
export const ContentSchema = z.looseObject({
  sources: z.array(PackageSourceSchema).default([]),
  presets: z.array(PackagePresetSchema).default([]),
  decks: z.array(PackageDeckSchema).default([]),
  notes: z.array(PackageNoteSchema).default([]),
  media: z.array(PackageMediaSchema).default([]),
  glossaries: z.array(PackageGlossarySchema).default([]),
  glossary: z.array(PackageGlossaryEntrySchema).default([]),
  links: z.array(PackageLinkRecordSchema).default([]),
  exams: z.array(PackageExamSchema).default([]),
  dayPlans: z.array(PackageDayPlanSchema).default([]),
  /** For whoever maintains the deck. The import ignores it. */
  feedback: z.array(PackageFeedbackSchema).optional(),
  /** Backups only: `UserSettings` without `updatedAt`. */
  settings: UserSettingsSchema.omit({ updatedAt: true }).partial().optional(),
});
export type Content = z.infer<typeof ContentSchema>;
export type PackageNote = z.infer<typeof PackageNoteSchema>;
