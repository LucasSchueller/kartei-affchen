import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  clampTransform,
  fitInto,
  focusTransform,
  IDENTITY,
  MOVE_THRESHOLD,
  panBy,
  zoomAt,
  type FrameSize,
  type PanZoom,
} from './panZoom';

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
 * With a mouse, Ctrl + wheel (also a trackpad pinch) zooms around the pointer.
 */
export function usePanZoom({
  ratio,
  actsAt,
}: {
  /** Width by height of the content; missing = it fills the frame. */
  ratio?: number;
  /** Whether a tap at this frame point does something itself; it never counts as a double tap. */
  actsAt?: (point: { x: number; y: number }) => boolean;
} = {}) {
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
  const content = useCallback((): FrameSize => {
    const f = frame();
    return ratio === undefined ? f : fitInto(f, ratio);
  }, [frame, ratio]);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const c = content();
      setSize(c);
      apply(clampTransform(transformRef.current, frame(), c));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [apply, content, frame]);

  const local = useCallback((e: { clientX: number; clientY: number }): Point => {
    const rect = frameRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  }, []);

  /** Moves softly to a new view instead of jumping there. */
  const [gliding, setGliding] = useState(false);
  const glide = useCallback(
    (next: PanZoom) => {
      setGliding(true);
      apply(next);
    },
    [apply],
  );
  const reset = useCallback(
    () => glide(clampTransform(IDENTITY, frame(), content())),
    [content, frame, glide],
  );
  const step = useCallback(
    (factor: number) => {
      const f = frame();
      glide(zoomAt(transformRef.current, factor, f.width / 2, f.height / 2, f, content()));
    },
    [content, frame, glide],
  );
  const zoomIn = useCallback(() => step(STEP), [step]);
  const zoomOut = useCallback(() => step(1 / STEP), [step]);
  /** Brings a part of the picture (relative box) into the middle, large enough to read. */
  const focusOn = useCallback(
    (box: { x: number; y: number; w: number; h: number }) =>
      glide(focusTransform(box, frame(), content())),
    [content, frame, glide],
  );

  // Needs a non-passive listener to keep the browser from zooming the page.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setGliding(false);
      const p = local(e);
      const factor = Math.exp(-e.deltaY * 0.01);
      apply(zoomAt(transformRef.current, factor, p.x, p.y, frame(), content()));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [apply, content, frame, local]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    setGliding(false);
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
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[data-pan-ignore]') || actsAt?.(point)) {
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
      else glide(zoomAt(t, 2, point.x, point.y, frame(), content()));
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
    gliding,
    zoomIn,
    zoomOut,
    /** Shows the whole picture. */
    reset,
    focusOn,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => release(e, false),
      onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => release(e, true),
      onClickCapture,
    },
  };
}
