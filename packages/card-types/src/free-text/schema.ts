import { z } from 'zod';

/** ADR 0019 section 4: free-text card with model answer and optional keywords. */
export const freeTextFieldsSchema = z.looseObject({
  prompt: z.string(),
  /** Model answer. */
  answer: z.string(),
  keywords: z.array(z.string()).default([]),
  extra: z.string().default(''),
});

export type FreeTextFields = z.infer<typeof freeTextFieldsSchema>;
