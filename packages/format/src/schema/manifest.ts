import { z } from 'zod';
import { PackageIdSchema } from './common.js';

/** `manifest.json`: small, read first. */
export const ManifestSchema = z.looseObject({
  format: z.literal('lernpaket'),
  /** Raised only on incompatible changes. */
  version: z.number().int().positive(),
  kind: z.enum(['share', 'backup']).default('share'),
  createdAt: z.iso.datetime().optional(),
  createdBy: z.string().optional(),
  /** Names the package, the same in all its versions (ADR 0032). Never makes a file invalid. */
  packageId: PackageIdSchema.optional().catch(undefined),
  /** Version of the content, like `1.2.0`. Never makes a file invalid. */
  packageVersion: z.string().min(1).max(50).optional().catch(undefined),
  includesProgress: z.boolean().default(false),
  counts: z
    .looseObject({
      decks: z.number().int().nonnegative(),
      notes: z.number().int().nonnegative(),
      cards: z.number().int().nonnegative(),
      logs: z.number().int().nonnegative(),
      media: z.number().int().nonnegative(),
    })
    .partial()
    .optional(),
  /** Card type to typeVersion of the writing app. */
  cardTypes: z.record(z.string(), z.number().int().nonnegative()).optional(),
});
export type Manifest = z.infer<typeof ManifestSchema>;
