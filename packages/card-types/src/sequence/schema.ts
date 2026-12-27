import { z } from 'zod';

export const sequenceStepSchema = z.looseObject({
  /** Stable, never reused. */
  id: z.string(),
  text: z.string(),
});

export const sequenceFieldsSchema = z.looseObject({
  prompt: z.string(),
  /** The steps in the right order. */
  steps: z.array(sequenceStepSchema).default([]),
  /** Shows arrows between the steps (arrow chain). */
  arrows: z.boolean().default(true),
});

export type SequenceStep = z.infer<typeof sequenceStepSchema>;
export type SequenceFields = z.infer<typeof sequenceFieldsSchema>;
