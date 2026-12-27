import { useMemo } from 'react';
import {
  boxAt,
  readingOrder,
  splitLines,
  type Box,
  type FoundBox,
  type IoFields,
  type Mask,
  type NewField,
} from '@kartei/card-types';
import { looksOf, usePicture } from '../looks';

/** Whether the middle of one of the two lies inside the other: then a field is there already. */
function meets(a: Box, b: Box): boolean {
  const holds = (o: Box, i: Box): boolean => {
    const x = i.x + i.w / 2;
    const y = i.y + i.h / 2;
    return x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h;
  };
  return holds(a, b) || holds(b, a);
}

function toField({ shape, points, x, y, w, h }: FoundBox): NewField {
  return { shape, x, y, w, h, ...(points ? { points } : {}) };
}

/** What the picture itself offers the editor: its boxes, their colours and lines. */
export function useFoundFields(fields: IoFields, url: string | undefined, selected?: Mask) {
  const picture = usePicture(url);
  const { masks } = fields;
  /** Boxes without a field, along the path. */
  const free = useMemo(
    () =>
      readingOrder(picture?.boxes ?? []).filter((box) => !masks.some((mask) => meets(box, mask))),
    [picture, masks],
  );
  const colors = useMemo(() => {
    const out = new Map<string, string>();
    for (const [id, look] of looksOf(fields, picture ?? null)) {
      if (look.color !== undefined) out.set(id, look.color);
    }
    return out;
  }, [fields, picture]);
  const lines = useMemo(
    () => (picture && selected?.shape === 'rect' ? splitLines(picture.pixels, selected) : []),
    [picture, selected],
  );
  return {
    free: useMemo(() => free.map(toField), [free]),
    fieldAt: (x: number, y: number): NewField | undefined => {
      const box = boxAt(free, x, y);
      return box && toField(box);
    },
    colors,
    lines,
  };
}
