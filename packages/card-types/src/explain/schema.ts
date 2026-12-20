import { z } from 'zod';

/** ADR 0019 section 4: explain-aloud card. */
export const explainFieldsSchema = z.looseObject({
  prompt: z.string(),
  /** Model explanation. */
  answer: z.string(),
  extra: z.string().default(''),
});

export type ExplainFields = z.infer<typeof explainFieldsSchema>;
