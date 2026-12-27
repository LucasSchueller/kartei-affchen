import { CardScheduleSchema, ReviewLogSchema } from '@kartei/core';
import { z } from 'zod';
import { OptionalTimeSchema, PackageIdSchema } from './common.js';

/** One line of `progress/cards.jsonl`. Informational: logs are authoritative (ADR 0007). */
export const ProgressCardSchema = z.looseObject({
  id: z.uuid(),
  noteId: PackageIdSchema,
  /** Stable card key within the note, needed to map cards onto another note id. */
  key: z.string().optional(),
  ordinal: z.number().int().nonnegative(),
  position: z.string().min(1).optional(),
  schedule: CardScheduleSchema,
  suspended: z.boolean().default(false),
  buriedUntil: z.iso.datetime().optional(),
  flags: z.array(z.string()).optional(),
  /** Backups only; shares carry it in `feedback` of `content.json`. */
  markNote: z.string().optional(),
  createdAt: OptionalTimeSchema,
  updatedAt: OptionalTimeSchema,
  deletedAt: OptionalTimeSchema.nullable(),
});
export type ProgressCard = z.infer<typeof ProgressCardSchema>;

/** One line of `progress/logs-NNNN.jsonl`; `fsrsBefore`/`fsrsAfter` may be missing and are recomputed. */
export const ProgressLogSchema = ReviewLogSchema.extend({
  fsrsBefore: CardScheduleSchema.optional(),
  fsrsAfter: CardScheduleSchema.optional(),
});
export type ProgressLog = z.infer<typeof ProgressLogSchema>;
