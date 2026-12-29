import type { FrameSize, PanZoom } from '../shared/panZoom';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_FONT = 18;
/** Average width of a letter and height of a line, in parts of the font size. */
const LETTER = 0.58;
const LINE = 1.2;

/** Largest font size (px) at which a text fits into a box, on one line or wrapped. */
export function fitFont(text: string, width: number, height: number): number | undefined {
  if (text === '' || width <= 0 || height <= 0) return undefined;
  const oneLine = Math.min(height / LINE, (width * 0.94) / (text.length * LETTER));
  const longestWord = Math.max(...text.split(/\s+/).map((word) => word.length));
  const wrapped = Math.min(
    Math.sqrt((width * height * 0.8) / (text.length * LETTER * LINE)),
    (width * 0.94) / (longestWord * LETTER),
    height / LINE,
  );
  return Math.min(MAX_FONT, Math.max(oneLine, wrapped));
}

/** Whether two boxes share some area; touching edges do not count. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The mask under a frame point, or the closest one within `reach` px. */
export function nearestMask(
  masks: readonly { id: string; box: Box }[],
  point: { x: number; y: number },
  t: PanZoom,
  size: FrameSize,
  reach: number,
): string | undefined {
  let best: { id: string; distance: number } | undefined;
  for (const { id, box } of masks) {
    const left = t.x + box.x * size.width * t.scale;
    const top = t.y + box.y * size.height * t.scale;
    const dx = Math.max(left - point.x, 0, point.x - left - box.w * size.width * t.scale);
    const dy = Math.max(top - point.y, 0, point.y - top - box.h * size.height * t.scale);
    const distance = Math.hypot(dx, dy);
    // The later mask lies on top, so it wins a tie.
    if (distance <= reach && (best === undefined || distance <= best.distance)) {
      best = { id, distance };
    }
  }
  return best?.id;
}
