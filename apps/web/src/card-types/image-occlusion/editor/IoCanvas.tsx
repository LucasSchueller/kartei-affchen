import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Ellipse, Image as KonvaImage, Layer, Line, Rect, Stage, Transformer } from 'react-konva';
import type { Box, IoEditorState, IoFields, Mask } from '@kartei/card-types';
import { logger } from '../../../errors/logger';

const FILL = '#f59e0b';
const STROKE = '#b45309';
const DEFAULT_OPACITY = 0.6;
/** Share of the window height the canvas may take (keeps the toolbar reachable on a tablet). */
const MAX_HEIGHT_SHARE = 0.7;
const MIN_DRAW = 0.01;

export interface IoCanvasProps {
  imageUrl: string | undefined;
  image: IoFields['image'];
  masks: readonly Mask[];
  selected: readonly string[];
  tool: IoEditorState['tool'];
  defaultColor: string | undefined;
  defaultOpacity: number | undefined;
  /** Accessible name of the drawing area. */
  label: string;
  onDraw: (shape: 'rect' | 'ellipse', box: Box) => void;
  onSelect: (ids: string[]) => void;
  onTransform: (id: string, box: Box) => void;
}

function useHtmlImage(url: string | undefined): HTMLImageElement | undefined {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    if (!url) {
      setImage(undefined);
      return;
    }
    let live = true;
    const el = new window.Image();
    el.onload = () => {
      if (live) setImage(el);
    };
    el.onerror = () => logger.warn('io editor image failed to load');
    el.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return image;
}

function useAvailableWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Drawing surface (Konva). Only `IoEditor.tsx` and `editor/` may import Konva (ESLint). */
export function IoCanvas(props: IoCanvasProps) {
  const { image, masks, selected, tool } = props;
  const wrapper = useRef<HTMLDivElement>(null);
  const available = useAvailableWidth(wrapper);
  const picture = useHtmlImage(props.imageUrl);
  const stage = useRef<Konva.Stage>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  );

  const ratio = image.width > 0 && image.height > 0 ? image.width / image.height : 1;
  const maxHeight = typeof window === 'undefined' ? 600 : window.innerHeight * MAX_HEIGHT_SHARE;
  const width = Math.max(1, Math.min(available, maxHeight * ratio));
  const height = width / ratio;

  const selectedKey = selected.join('\n');
  useEffect(() => {
    const tr = transformer.current;
    if (!tr) return;
    const ids = selectedKey === '' ? [] : selectedKey.split('\n');
    tr.nodes(
      tool === 'select'
        ? ids.flatMap((id) => {
            const node = nodes.current.get(id);
            return node ? [node] : [];
          })
        : [],
    );
    tr.getLayer()?.batchDraw();
  }, [selectedKey, tool, masks]);

  const relative = (): { x: number; y: number } | undefined => {
    const pos = stage.current?.getPointerPosition();
    if (!pos) return undefined;
    return {
      x: Math.min(1, Math.max(0, pos.x / width)),
      y: Math.min(1, Math.max(0, pos.y / height)),
    };
  };

  const drawing = tool === 'rect' || tool === 'ellipse';

  const onDown = (e: KonvaEventObject<PointerEvent>): void => {
    const p = relative();
    if (!p) return;
    if (drawing) setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    else if (
      tool === 'select' &&
      (e.target === e.target.getStage() || e.target.name() === 'background')
    ) {
      props.onSelect([]);
    }
  };
  const onMove = (): void => {
    const p = relative();
    if (p && draft) setDraft({ ...draft, x1: p.x, y1: p.y });
  };
  const onUp = (): void => {
    if (!draft) return;
    const box = {
      x: Math.min(draft.x0, draft.x1),
      y: Math.min(draft.y0, draft.y1),
      w: Math.abs(draft.x1 - draft.x0),
      h: Math.abs(draft.y1 - draft.y0),
    };
    setDraft(null);
    // A tap without dragging is not a shape.
    if (box.w >= MIN_DRAW && box.h >= MIN_DRAW && (tool === 'rect' || tool === 'ellipse')) {
      props.onDraw(tool, box);
    }
  };

  /** Relative box of a node after drag or transform; the scale is folded into the size. */
  const commit = (id: string, node: Konva.Node): void => {
    const r = node.getClientRect({ skipStroke: true, skipShadow: true });
    node.scale({ x: 1, y: 1 });
    props.onTransform(id, {
      x: r.x / width,
      y: r.y / height,
      w: r.width / width,
      h: r.height / height,
    });
  };

  const draftBox = useMemo(
    () =>
      draft && {
        x: Math.min(draft.x0, draft.x1) * width,
        y: Math.min(draft.y0, draft.y1) * height,
        w: Math.abs(draft.x1 - draft.x0) * width,
        h: Math.abs(draft.y1 - draft.y0) * height,
      },
    [draft, width, height],
  );

  const common = (m: Mask) => ({
    fill: m.color ?? props.defaultColor ?? FILL,
    opacity: m.opacity ?? props.defaultOpacity ?? DEFAULT_OPACITY,
    stroke: STROKE,
    strokeWidth: 2,
    strokeScaleEnabled: false,
    listening: tool === 'select',
    draggable: tool === 'select' && m.shape !== 'polygon',
    ref: (node: Konva.Node | null) => {
      if (node) nodes.current.set(m.id, node);
      else nodes.current.delete(m.id);
    },
    onPointerDown: (e: KonvaEventObject<PointerEvent>) => {
      e.cancelBubble = true;
      props.onSelect([m.id]);
    },
    onDragEnd: (e: KonvaEventObject<DragEvent>) => commit(m.id, e.target),
    onTransformEnd: (e: KonvaEventObject<Event>) => commit(m.id, e.target),
  });

  return (
    <div
      ref={wrapper}
      role="img"
      aria-label={props.label}
      data-testid="io-canvas"
      className="w-full"
      style={{ touchAction: 'none' }}
    >
      {available > 0 ? (
        <Stage
          ref={stage}
          width={width}
          height={height}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
        >
          <Layer>
            {picture ? (
              <KonvaImage image={picture} width={width} height={height} name="background" />
            ) : null}
            {masks.map((m) => {
              if (m.shape === 'ellipse') {
                return (
                  <Ellipse
                    key={m.id}
                    x={(m.x + m.w / 2) * width}
                    y={(m.y + m.h / 2) * height}
                    radiusX={(m.w / 2) * width}
                    radiusY={(m.h / 2) * height}
                    {...common(m)}
                  />
                );
              }
              if (m.shape === 'polygon') {
                return (
                  <Line
                    key={m.id}
                    points={(m.points ?? []).flatMap(([px, py]) => [px * width, py * height])}
                    closed
                    {...common(m)}
                  />
                );
              }
              return (
                <Rect
                  key={m.id}
                  x={m.x * width}
                  y={m.y * height}
                  width={m.w * width}
                  height={m.h * height}
                  {...common(m)}
                />
              );
            })}
            {draftBox && tool === 'ellipse' ? (
              <Ellipse
                x={draftBox.x + draftBox.w / 2}
                y={draftBox.y + draftBox.h / 2}
                radiusX={draftBox.w / 2}
                radiusY={draftBox.h / 2}
                fill={FILL}
                opacity={DEFAULT_OPACITY}
                stroke={STROKE}
                listening={false}
              />
            ) : null}
            {draftBox && tool === 'rect' ? (
              <Rect
                x={draftBox.x}
                y={draftBox.y}
                width={draftBox.w}
                height={draftBox.h}
                fill={FILL}
                opacity={DEFAULT_OPACITY}
                stroke={STROKE}
                listening={false}
              />
            ) : null}
            <Transformer
              ref={transformer}
              rotateEnabled={false}
              flipEnabled={false}
              keepRatio={false}
              anchorSize={16}
              ignoreStroke
              boundBoxFunc={(oldBox, newBox) =>
                newBox.width < 8 || newBox.height < 8 ? oldBox : newBox
              }
            />
          </Layer>
        </Stage>
      ) : null}
    </div>
  );
}
