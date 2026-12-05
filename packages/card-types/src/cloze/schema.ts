import { z } from 'zod';

export const clozeFieldsSchema = z.looseObject({
  text: z.string(),
  mode: z.enum(['perCloze', 'single']).default('perCloze'),
});

export type ClozeFields = z.infer<typeof clozeFieldsSchema>;
