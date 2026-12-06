import { z } from 'zod';

export const choiceOptionSchema = z.looseObject({
  id: z.string(),
  text: z.string(),
  /** "Is to be chosen", also for negated questions. */
  correct: z.boolean(),
  explanation: z.string().optional(),
  /** Keeps the option at its stored index when shuffling. */
  pinned: z.boolean().optional(),
});

export const choiceFieldsSchema = z.looseObject({
  question: z.string(),
  kind: z.enum(['single', 'multiple']),
  /** "Which statement is not true?" (display emphasis only, never changes grading). */
  negated: z.boolean(),
  shuffle: z.boolean(),
  options: z.array(choiceOptionSchema),
});

export type ChoiceOption = z.infer<typeof choiceOptionSchema>;
export type ChoiceFields = z.infer<typeof choiceFieldsSchema>;
