import { z } from 'zod';

export const tableRowSchema = z.looseObject({
  /** Stable, never reused: it is part of the card key in `perRow` mode. */
  id: z.string(),
  label: z.string(),
  value: z.string(),
});

export const tableFieldsSchema = z.looseObject({
  title: z.string(),
  rows: z.array(tableRowSchema).default([]),
  /** `explore`: one card for all rows; `perRow`: one card per row. */
  mode: z.enum(['explore', 'perRow']).default('explore'),
});

export type TableRow = z.infer<typeof tableRowSchema>;
export type TableFields = z.infer<typeof tableFieldsSchema>;
