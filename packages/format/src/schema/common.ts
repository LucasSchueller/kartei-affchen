import { z } from 'zod';

/** Package ids are any non-empty string (readable ids allowed); see `localId`. */
export const PackageIdSchema = z.string().min(1).max(200);

/** Format timestamps are optional and not required to carry milliseconds. */
export const OptionalTimeSchema = z.iso.datetime().optional();

export const PackageSourceRefSchema = z.looseObject({
  sourceId: PackageIdSchema,
  page: z.string().optional(),
  section: z.string().optional(),
});
