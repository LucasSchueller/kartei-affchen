import { z } from 'zod';

export const matchPairSchema = z.looseObject({
  /** Stable, never reused. */
  id: z.string(),
  left: z.string(),
  right: z.string(),
});

export const matchFieldsSchema = z.looseObject({
  prompt: z.string(),
  pairs: z.array(matchPairSchema).default([]),
});

export type MatchPair = z.infer<typeof matchPairSchema>;
export type MatchFields = z.infer<typeof matchFieldsSchema>;
