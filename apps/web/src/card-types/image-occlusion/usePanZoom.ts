import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  clampTransform,
  fitInto,
  IDENTITY,
  MOVE_THRESHOLD,
  panBy,
  startScale,
  zoomAt,
  type FrameSize,
  type PanZoom,
} from './panZoom';

const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 24;

interface Point {
  x: number;
  y: number;
}

/**
 * Pointer-based zoom and pan (no library): two fingers zoom around their midpoint, one finger
 * pans only while zoomed, a double tap zooms 2x or back. Small movements (< 8 px) stay taps.
 * With a mouse, Ctrl + wheel (also a trackpad pinch) zooms around the pointer.
 */
export function usePanZoom({
  ratio,
  enlarged = false,
  actsAt,
}: {
  /** Width by height of the picture. */
  ratio: number;
  /** Start zoomed in when the picture would leave much of the frame empty. */
  enlarged?: boolean;
  /** Whether a tap at this frame point does something itself; it never counts as a double tap. */
  actsAt: (point: { x: number; y: number }) => boolean;
}) {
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
  const [size, setSize] = useState<FrameSize>({ width: 0, height: 0 });
  const content = useCallback(() => fitInto(frame(), ratio), [frame, ratio]);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    let first = true;
    const measure = () => {
      const f = frame();
      const c = fitInto(f, ratio);
      setSize(c);
      if (first && enlarged) {
        const scale = startScale(f, c);
        const x = (f.width - c.width * scale) / 2;
        const y = (f.height - c.height * scale) / 2;
        apply(clampTransform({ scale, x, y }, f, c));
      } else apply(clampTransform(transformRef.current, f, c));
      if (f.width > 0) first = false;
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [apply, enlarged, frame, ratio]);

  const local = useCallback((e: { clientX: number; clientY: number }): Point => {
    const rect = frameRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  }, []);

  const reset = useCallback(
    () => apply(clampTransform(IDENTITY, frame(), content())),
    [apply, content, frame],
  );

  // Needs a non-passive listener to keep the browser from zooming the page.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const p = local(e);
      const factor = Math.exp(-e.deltaY * 0.01);
      apply(zoomAt(transformRef.current, factor, p.x, p.y, frame(), content()));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [apply, content, frame, local]);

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
        const factor = distance / pinch.current.distance;
        apply(zoomAt(transformRef.current, factor, mid.x, mid.y, frame(), content()));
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
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      apply(panBy(transformRef.current, dx, dy, frame(), content()));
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
    if (actsAt(point)) {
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
      if (t.scale > 1) reset();
      else apply(zoomAt(t, 2, point.x, point.y, frame(), content()));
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
    /** Size of the picture in px before zooming; 0 until it is measured. */
    size,
    reset,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => release(e, false),
      onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => release(e, true),
      onClickCapture,
    },
  };
}
