/** Pure math of the review image: zoom and pan as a CSS transform (origin top left). */
export interface PanZoom {
  /** Zoom factor, 1 to `MAX_SCALE`. */
  scale: number;
  /** Translation in px of the unscaled frame (<= 0 and >= frame * (1 - scale)). */
  x: number;
  y: number;
}

export interface FrameSize {
  width: number;
  height: number;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 6;
/** Movement in px before a touch counts as dragging instead of tapping. */
export const MOVE_THRESHOLD = 8;

export const IDENTITY: PanZoom = { scale: 1, x: 0, y: 0 };

/** Limits the scale to 1x..6x and the offset so the image never leaves the frame. */
export function clampTransform(t: PanZoom, frame: FrameSize): PanZoom {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isFinite(t.scale) ? t.scale : 1));
  const clamp = (v: number, size: number): number => {
    const min = size * (1 - scale);
    return Math.min(0, Math.max(min, Number.isFinite(v) ? v : 0));
  };
  return { scale, x: clamp(t.x, frame.width), y: clamp(t.y, frame.height) };
}

/** Zooms by `factor` keeping the frame point (cx, cy) fixed (as far as the limits allow). */
export function zoomAt(
  t: PanZoom,
  factor: number,
  cx: number,
  cy: number,
  frame: FrameSize,
): PanZoom {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, t.scale * factor));
  const ratio = scale / t.scale;
  return clampTransform({ scale, x: cx - (cx - t.x) * ratio, y: cy - (cy - t.y) * ratio }, frame);
}

/** Moves the image by (dx, dy) px, within the limits. */
export function panBy(t: PanZoom, dx: number, dy: number, frame: FrameSize): PanZoom {
  return clampTransform({ ...t, x: t.x + dx, y: t.y + dy }, frame);
}
