import { z } from 'zod';

/** Building blocks of a chart; each brings its shape, colours and border along (`look.ts`). */
export const FLOW_KINDS = [
  'terminal',
  'decision',
  'action',
  'procedure',
  'highlight',
  'parallel',
  'info',
  'reference',
] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

export const FLOW_SHAPES = [
  'rect',
  'rounded',
  'pill',
  'hexagon',
  'diamond',
  'ellipse',
  'striped',
  'polygon',
] as const;
export type FlowShape = (typeof FLOW_SHAPES)[number];

export const flowPointSchema = z.tuple([z.number(), z.number()]);
export type FlowPoint = z.infer<typeof flowPointSchema>;

/** Look of a line of the original. All measures of the original share one unit. */
const strokeShape = {
  color: z.string().optional(),
  width: z.number().optional(),
  dashed: z.boolean().optional(),
  /** `false` leaves the arrow head out, e.g. where a line runs into another one. */
  arrow: z.boolean().optional(),
};

export const flowLinkSchema = z.looseObject({
  /** Id of the box this way leads to. */
  to: z.string(),
  /** Written next to the way, e.g. "yes" or "no". */
  label: z.string().optional(),
  /** Bends of the line in the original, without its ends on the boxes. */
  via: z.array(flowPointSchema).optional(),
  /** Where the line ends in the original if not at the box, e.g. on another line. */
  end: flowPointSchema.optional(),
  /** Middle of the label in the original. */
  labelAt: flowPointSchema.optional(),
  ...strokeShape,
});

export const flowBoxSchema = z.looseObject({
  /** Stable, never reused. */
  id: z.string(),
  text: z.string(),
  /** Building block; the fields below change single parts of its look. */
  kind: z.string().optional(),
  /** `#rrggbb`; without it (and without `kind`) the box looks like the card. */
  color: z.string().optional(),
  /** Open from the start, for orientation; it is not asked. */
  given: z.boolean().optional(),
  /** Stands beside the flow: no way leads to it or away from it. */
  loose: z.boolean().optional(),
  /** Ways out of the box. Missing = to the next box of the list, empty = the flow ends here. */
  next: z.array(flowLinkSchema).optional(),

  // Only for the view "as in the original".
  /** Place and size in units of `original`. */
  at: z.looseObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
  shape: z.string().optional(),
  /** Corners of a `polygon` as shares of the box, 0 to 1. */
  points: z.array(flowPointSchema).optional(),
  /** Lower colour of a gradient that starts with `color`. */
  colorTo: z.string().optional(),
  textColor: z.string().optional(),
  border: z.string().optional(),
  borderWidth: z.number().optional(),
  dashed: z.boolean().optional(),
  textSize: z.number().optional(),
  align: z.enum(['left', 'center']).optional(),
  valign: z.enum(['top', 'middle']).optional(),
});

/** The sheet the original is rebuilt on. */
export const flowOriginalSchema = z.looseObject({
  /** Size in any unit, e.g. the pixels of the picture the places were measured in. */
  w: z.number(),
  h: z.number(),
  background: z.string().optional(),
  textSize: z.number().optional(),
  /** Usual width of borders and lines. */
  lineWidth: z.number().optional(),
  /** Lines that belong to no way, e.g. a divider. */
  lines: z.array(z.looseObject({ points: z.array(flowPointSchema), ...strokeShape })).optional(),
});

export const flowFieldsSchema = z.looseObject({
  prompt: z.string(),
  /** In the order they are learned, from top to bottom. */
  boxes: z.array(flowBoxSchema).default([]),
  /** With it, and a place for every box, the chart can be shown as in the original. */
  original: flowOriginalSchema.optional(),
});

export type FlowLink = z.infer<typeof flowLinkSchema>;
export type FlowBox = z.infer<typeof flowBoxSchema>;
export type FlowOriginal = z.infer<typeof flowOriginalSchema>;
export type FlowFields = z.infer<typeof flowFieldsSchema>;
