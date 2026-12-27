import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import {
  accepts,
  drawStrokes,
  notePointer,
  readScratchOpen,
  writeScratchOpen,
  type ScratchPoint,
  type Stroke,
} from './scratch';

/** The drawing surface. Strokes live in memory only and go away with the card. */
function Surface() {
  const { t } = useTranslation();
  const canvas = useRef(null as HTMLCanvasElement | null);
  const strokes = useRef([] as Stroke[]);
  const active = useRef(new Map());
  const [count, setCount] = useState(0);

  const redraw = useCallback(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    // Sharp on retina: the backing store has device pixels, drawing uses CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(el.clientWidth * ratio);
    const height = Math.round(el.clientHeight * ratio);
    if (el.width !== width || el.height !== height) {
      el.width = width;
      el.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, el.clientWidth, el.clientHeight);
    // The ink colour is a token on the element, so it follows light and dark.
    drawStrokes(ctx, strokes.current, getComputedStyle(el).color);
  }, []);

  useEffect(() => {
    redraw();
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(redraw);
    if (canvas.current) size?.observe(canvas.current);
    const theme = new MutationObserver(redraw);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', redraw);
    return () => {
      size?.disconnect();
      theme.disconnect();
      scheme?.removeEventListener('change', redraw);
    };
  }, [redraw]);

  function changed() {
    setCount(strokes.current.length);
    redraw();
  }

  function pointOf(e: { clientX: number; clientY: number; pressure: number }): ScratchPoint {
    const box = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top, pressure: e.pressure };
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || !accepts(e.pointerType)) return;
    notePointer(e.pointerType);
    if (e.pointerType === 'pen') {
      // A palm that touched just before the pen leaves no mark.
      const palm = [...active.current.values()].filter((s: Stroke) => s.pointerType === 'touch');
      strokes.current = strokes.current.filter((s) => !palm.includes(s));
      for (const [id, s] of active.current) if (palm.includes(s)) active.current.delete(id);
    }
    e.preventDefault();
    canvas.current?.setPointerCapture?.(e.pointerId);
    const stroke: Stroke = { pointerType: e.pointerType, points: [pointOf(e)] };
    strokes.current = [...strokes.current, stroke];
    active.current.set(e.pointerId, stroke);
    changed();
  }

  function move(e: PointerEvent) {
    const stroke = active.current.get(e.pointerId) as Stroke | undefined;
    if (!stroke) return;
    stroke.points.push(pointOf(e));
    redraw();
  }

  function up(e: PointerEvent) {
    active.current.delete(e.pointerId);
  }

  function undo() {
    active.current.clear();
    strokes.current = strokes.current.slice(0, -1);
    changed();
  }

  function clear() {
    active.current.clear();
    strokes.current = [];
    changed();
  }

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvas}
        data-testid="scratch-canvas"
        data-strokes={count}
        role="img"
        aria-label={t('scratchPad.canvas')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        className="ka-card h-72 w-full touch-none text-fg select-none"
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={count === 0}
          onClick={undo}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          <Icon name="undo" size={16} />
          {t('scratchPad.undo')}
        </button>
        <button
          type="button"
          disabled={count === 0}
          onClick={clear}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          <Icon name="trash" size={16} />
          {t('scratchPad.clear')}
        </button>
      </div>
    </div>
  );
}

/**
 * Scratch pad below the card (concept 4.9): write before revealing. Mount it per shown card, so it
 * starts empty; whether it is open is remembered on this device.
 */
export function ScratchPad() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(readScratchOpen);
  return (
    <section aria-label={t('scratchPad.title')} className="flex flex-col gap-2">
      <button
        type="button"
        aria-pressed={open}
        onClick={() => {
          writeScratchOpen(!open);
          setOpen(!open);
        }}
        className="ka-btn ka-btn--glass ka-btn--compact self-end"
      >
        <Icon name="edit" size={16} />
        {t('scratchPad.title')}
      </button>
      {open && <Surface />}
    </section>
  );
}
