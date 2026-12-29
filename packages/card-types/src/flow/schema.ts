import { z } from 'zod';

export const flowLinkSchema = z.looseObject({
  /** Id of the box this way leads to. */
  to: z.string(),
  /** Written next to the way, e.g. "yes" or "no". */
  label: z.string().optional(),
});

export const flowBoxSchema = z.looseObject({
  /** Stable, never reused. */
  id: z.string(),
  text: z.string(),
  /** `#rrggbb`; without it the box looks like the card. */
  color: z.string().optional(),
  /** Open from the start, for orientation; it is not asked. */
  given: z.boolean().optional(),
  /** Ways out of the box. Missing = to the next box of the list, empty = the flow ends here. */
  next: z.array(flowLinkSchema).optional(),
});

export const flowFieldsSchema = z.looseObject({
  prompt: z.string(),
  /** In the order they are learned, from top to bottom. */
  boxes: z.array(flowBoxSchema).default([]),
});

export type FlowLink = z.infer<typeof flowLinkSchema>;
export type FlowBox = z.infer<typeof flowBoxSchema>;
export type FlowFields = z.infer<typeof flowFieldsSchema>;
