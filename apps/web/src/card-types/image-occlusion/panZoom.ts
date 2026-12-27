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

/** Size of the whole picture at scale 1, as large as it fits into the frame. */
export function fitInto(frame: FrameSize, ratio: number): FrameSize {
  const width = Math.min(frame.width, frame.height * ratio);
  return { width, height: width / ratio };
}

/**
 * Limits the scale to 1x..6x and the offset so the picture never leaves the frame. A picture
 * (`content`) that is smaller than the frame in one direction stays centred there.
 */
export function clampTransform(t: PanZoom, frame: FrameSize, content: FrameSize = frame): PanZoom {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isFinite(t.scale) ? t.scale : 1));
  const clamp = (v: number, outer: number, inner: number): number => {
    const min = outer - inner * scale;
    if (min >= 0) return min / 2;
    return Math.min(0, Math.max(min, Number.isFinite(v) ? v : 0));
  };
  return {
    scale,
    x: clamp(t.x, frame.width, content.width),
    y: clamp(t.y, frame.height, content.height),
  };
}

/** Zooms by `factor` keeping the frame point (cx, cy) fixed (as far as the limits allow). */
export function zoomAt(
  t: PanZoom,
  factor: number,
  cx: number,
  cy: number,
  frame: FrameSize,
  content: FrameSize = frame,
): PanZoom {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, t.scale * factor));
  const ratio = scale / t.scale;
  return clampTransform(
    { scale, x: cx - (cx - t.x) * ratio, y: cy - (cy - t.y) * ratio },
    frame,
    content,
  );
}

/** Moves the image by (dx, dy) px, within the limits. */
export function panBy(
  t: PanZoom,
  dx: number,
  dy: number,
  frame: FrameSize,
  content: FrameSize = frame,
): PanZoom {
  return clampTransform({ ...t, x: t.x + dx, y: t.y + dy }, frame, content);
}

/**
 * Zoom a full-screen picture starts with: a picture that leaves much of the screen empty (wide
 * diagram, upright phone) starts larger, any other one starts whole.
 */
export function startScale(frame: FrameSize, content: FrameSize): number {
  if (content.width <= 0 || content.height <= 0) return 1;
  const cover = Math.max(frame.width / content.width, frame.height / content.height);
  return cover > 1.6 ? Math.min(cover, 2) : 1;
}
