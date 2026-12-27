import { z } from 'zod';

const unit = z.number().min(0).max(1);
const point = z.tuple([unit, unit]);

/** One covering shape; coordinates are relative (0..1) to the image. */
export const maskSchema = z
  .looseObject({
    id: z.string().min(1),
    shape: z.enum(['rect', 'ellipse', 'polygon']),
    x: unit,
    y: unit,
    w: unit,
    h: unit,
    points: z.array(point).optional(),
    answer: z.string().optional(),
    hint: z.string().optional(),
    group: z.string().optional(),
    color: z.string().optional(),
    opacity: unit.optional(),
  })
  .refine((m) => m.shape !== 'polygon' || (m.points?.length ?? 0) >= 3, {
    path: ['points'],
    message: 'polygon needs at least 3 points',
  });

export const ioFieldsSchema = z.looseObject({
  /** Natural size of the stored image. */
  image: z.looseObject({
    mediaId: z.string(),
    width: z.number().min(0),
    height: z.number().min(0),
  }),
  mode: z.enum(['explore', 'guessOneHideAll', 'guessOneShowRest']).default('explore'),
  /** Optional Markdown shown above the image (Anki's "Header" field, ADR 0015 section 5). */
  header: z.string().optional(),
  masks: z.array(maskSchema),
  style: z.looseObject({ color: z.string().optional(), opacity: unit.optional() }).optional(),
});

export type Mask = z.infer<typeof maskSchema>;
export type IoFields = z.infer<typeof ioFieldsSchema>;
export type Box = { x: number; y: number; w: number; h: number };

export interface IoSubItem {
  /** Group id, or the mask id of an ungrouped mask. */
  id: string;
  maskIds: string[];
  label: string;
}

/** Sub-item id of a mask: its group, or itself when ungrouped. */
export function subItemIdOf(mask: Pick<Mask, 'id' | 'group'>): string {
  return mask.group ? mask.group : mask.id;
}

/**
 * Sub-items in order of first occurrence in `masks`. The label is the first
 * non-empty answer of the group, else the 1-based position (the view adds the
 * translated "field" wording).
 */
export function subItemsOf(fields: IoFields): IoSubItem[] {
  const byId = new Map<string, IoSubItem>();
  for (const mask of fields.masks) {
    const id = subItemIdOf(mask);
    let item = byId.get(id);
    if (!item) {
      item = { id, maskIds: [], label: '' };
      byId.set(id, item);
    }
    item.maskIds.push(mask.id);
    if (item.label === '' && mask.answer && mask.answer.trim() !== '') {
      item.label = mask.answer.trim();
    }
  }
  const items = [...byId.values()];
  items.forEach((item, i) => {
    if (item.label === '') item.label = String(i + 1);
  });
  return items;
}

/** Bounding box of a polygon (all zeros for an empty point list). */
export function polygonBounds(points: readonly (readonly [number, number])[]): Box {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of points) {
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function insidePolygon(
  points: readonly (readonly [number, number])[],
  x: number,
  y: number,
): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i] as readonly [number, number];
    const [xj, yj] = points[j] as readonly [number, number];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point lies on the mask itself, not only in its bounding box. */
export function maskContains(mask: Mask, x: number, y: number): boolean {
  if (mask.shape === 'polygon') return insidePolygon(mask.points ?? [], x, y);
  if (mask.shape === 'ellipse') {
    if (mask.w <= 0 || mask.h <= 0) return false;
    const dx = (x - (mask.x + mask.w / 2)) / (mask.w / 2);
    const dy = (y - (mask.y + mask.h / 2)) / (mask.h / 2);
    return dx * dx + dy * dy <= 1;
  }
  return x >= mask.x && x <= mask.x + mask.w && y >= mask.y && y <= mask.y + mask.h;
}

/** Sub-item id under a relative point; the topmost (last) mask wins. */
export function hitTest(fields: IoFields, x: number, y: number): string | undefined {
  for (let i = fields.masks.length - 1; i >= 0; i--) {
    const mask = fields.masks[i] as Mask;
    if (maskContains(mask, x, y)) return subItemIdOf(mask);
  }
  return undefined;
}
