import { z } from 'zod';

export const basicFieldsSchema = z.looseObject({
  front: z.string(),
  back: z.string(),
  reverse: z.boolean(),
});

export type BasicFields = z.infer<typeof basicFieldsSchema>;
