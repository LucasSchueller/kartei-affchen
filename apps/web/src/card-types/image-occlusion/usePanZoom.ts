import { useCallback, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { IDENTITY, MOVE_THRESHOLD, panBy, zoomAt, type FrameSize, type PanZoom } from './panZoom';

const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 24;
const STEP = 1.5;

interface Point {
  x: number;
  y: number;
}

/**
 * Pointer-based zoom and pan (no library): two fingers zoom around their midpoint, one finger
 * pans only while zoomed, a double tap zooms 2x or back. Small movements (< 8 px) stay taps.
 * Taps on `[data-pan-ignore]` elements never count as double taps (they act on their own).
 */
export function usePanZoom() {
  const [transform, setTransform] = useState<PanZoom>(IDENTITY);
  const frameRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef(transform);
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<{ point: Point; moved: boolean } | null>(null);
  const pinch = useRef<{ distance: number } | null>(null);
  const suppressClick = useRef(false);
  const lastTap = useRef<{ time: number; point: Point } | null>(null);

  const apply = useCallback((next: PanZoom) => {
    transformRef.current = next;
    setTransform(next);
  }, []);

  const frame = useCallback((): FrameSize => {
    const el = frameRef.current;
    return { width: el?.clientWidth ?? 0, height: el?.clientHeight ?? 0 };
  }, []);

  const local = useCallback((e: { clientX: number; clientY: number }): Point => {
    const rect = frameRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  }, []);

  const centre = useCallback((): Point => {
    const f = frame();
    return { x: f.width / 2, y: f.height / 2 };
  }, [frame]);

  const zoomIn = useCallback(() => {
    const c = centre();
    apply(zoomAt(transformRef.current, STEP, c.x, c.y, frame()));
  }, [apply, centre, frame]);
  const zoomOut = useCallback(() => {
    const c = centre();
    apply(zoomAt(transformRef.current, 1 / STEP, c.x, c.y, frame()));
  }, [apply, centre, frame]);
  const maximize = useCallback(() => apply(IDENTITY), [apply]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 1) {
      start.current = { point: local(e), moved: false };
      suppressClick.current = false;
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) };
      suppressClick.current = true;
      if (start.current) start.current.moved = true;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(e.pointerId);
    if (!previous) return;
    const point = local(e);
    pointers.current.set(e.pointerId, point);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.distance > 0 && distance > 0) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        apply(
          zoomAt(transformRef.current, distance / pinch.current.distance, mid.x, mid.y, frame()),
        );
      }
      pinch.current = { distance };
      return;
    }
    const s = start.current;
    if (!s) return;
    if (!s.moved && Math.hypot(point.x - s.point.x, point.y - s.point.y) > MOVE_THRESHOLD) {
      s.moved = true;
      // Only a drag in the zoomed image swallows the click that would follow.
      if (transformRef.current.scale > 1) suppressClick.current = true;
    }
    if (s.moved && transformRef.current.scale > 1) {
      apply(panBy(transformRef.current, point.x - previous.x, point.y - previous.y, frame()));
    }
  };

  const release = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const point = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size > 0) return;
    const s = start.current;
    start.current = null;
    if (cancelled || !s || s.moved || !point) return;
    // A tap: two close taps on the background zoom.
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[data-pan-ignore]')) {
      lastTap.current = null;
      return;
    }
    const now = e.timeStamp;
    const last = lastTap.current;
    if (
      last &&
      now - last.time < DOUBLE_TAP_MS &&
      Math.hypot(point.x - last.point.x, point.y - last.point.y) < DOUBLE_TAP_DISTANCE
    ) {
      lastTap.current = null;
      const t = transformRef.current;
      apply(t.scale > 1 ? IDENTITY : zoomAt(t, 2, point.x, point.y, frame()));
    } else {
      lastTap.current = { time: now, point };
    }
  };

  /** Swallows the click that ends a drag or pinch so it does not hit a field. */
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return {
    frameRef,
    transform,
    zoomIn,
    zoomOut,
    maximize,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => release(e, false),
      onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => release(e, true),
      onClickCapture,
    },
  };
}
