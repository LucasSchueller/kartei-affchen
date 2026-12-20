import { z } from 'zod';

/** `manifest.json`: small, read first. */
export const ManifestSchema = z.looseObject({
  format: z.literal('lernpaket'),
  /** Raised only on incompatible changes. */
  version: z.number().int().positive(),
  kind: z.enum(['share', 'backup']).default('share'),
  createdAt: z.iso.datetime().optional(),
  createdBy: z.string().optional(),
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
