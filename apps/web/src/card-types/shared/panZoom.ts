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

/** Share of the frame a part takes when it is brought closer; the rest shows where it belongs. */
const FOCUS_SHARE = 0.5;
/** Wide enough to read on any screen; more would only hide the surroundings. */
const FOCUS_MAX_WIDTH = 300;
const FOCUS_MAX_SCALE = 4;

/** View with a part of the picture (relative box) in the middle, never smaller than whole. */
export function focusTransform(
  box: { x: number; y: number; w: number; h: number },
  frame: FrameSize,
  content: FrameSize,
): PanZoom {
  const width = box.w * content.width;
  const height = box.h * content.height;
  if (!(width > 0 && height > 0)) return clampTransform(IDENTITY, frame, content);
  const scale = Math.max(
    1,
    Math.min(
      FOCUS_MAX_SCALE,
      Math.min(frame.width * FOCUS_SHARE, FOCUS_MAX_WIDTH) / width,
      (frame.height * FOCUS_SHARE) / height,
    ),
  );
  return clampTransform(
    {
      scale,
      x: frame.width / 2 - (box.x + box.w / 2) * content.width * scale,
      y: frame.height / 2 - (box.y + box.h / 2) * content.height * scale,
    },
    frame,
    content,
  );
}
