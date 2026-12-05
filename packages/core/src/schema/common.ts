import { z } from 'zod';

/** Any UUID (new ones are UUIDv7, card ids are UUIDv5). */
export const IdSchema = z.uuid();
export type Id = z.infer<typeof IdSchema>;

/** ISO-8601 UTC with milliseconds, e.g. 2026-12-05T10:00:00.000Z (sortable as string). */
export const IsoDateTimeSchema = z.iso.datetime({ precision: 3 });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

/** Study day as YYYY-MM-DD. */
export const IsoDateSchema = z.iso.date();
export type IsoDate = z.infer<typeof IsoDateSchema>;

/** Fields every editable entity carries (soft delete, sync preparation). */
export const timestampShape = {
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  deletedAt: IsoDateTimeSchema.nullable(),
};

export const TierSchema = z.enum(['kern', 'vertiefung']);
export type Tier = z.infer<typeof TierSchema>;

export const SourceRefSchema = z.looseObject({
  sourceId: IdSchema,
  page: z.string().optional(),
  section: z.string().optional(),
});
export type SourceRef = z.infer<typeof SourceRefSchema>;
