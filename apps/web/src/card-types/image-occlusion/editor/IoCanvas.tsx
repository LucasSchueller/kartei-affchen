import { Fragment, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import {
  Circle,
  Ellipse,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import { useTranslation } from 'react-i18next';
import {
  polygonBounds,
  subItemIdOf,
  type Box,
  type IoEditorState,
  type IoFields,
  type Mask,
} from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { logger } from '../../../errors/logger';
import { IDENTITY, MAX_SCALE, panBy, zoomAt, type PanZoom } from '../../shared/panZoom';
import { groupColor, KEY_BOX, nudgeBox, polygonTap, toRelative } from './geometry';

const FILL = '#f59e0b';
const STROKE = '#b45309';
const NUMBER_DONE = '#1560BD';
const DEFAULT_OPACITY = 0.6;
/** Share of the window height the canvas may take (keeps the toolbar reachable on a tablet). */
const MAX_HEIGHT_SHARE = 0.7;
const MIN_DRAW = 0.01;
const ZOOM_STEP = 1.5;
/** Radius of the polygon point handles in screen px. */
const HANDLE_RADIUS = 9;
/** Fields smaller than this (screen px) get only small corner handles. */
const SMALL_FIELD = 56;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
/** Radius of the numbers of the tool `order` in screen px. */
const NUMBER_RADIUS = 13;

interface Point {
  x: number;
  y: number;
}

export interface IoCanvasProps {
  imageUrl: string | undefined;
  image: IoFields['image'];
  masks: readonly Mask[];
  selected: readonly string[];
  tool: IoEditorState['tool'];
  /** Polygon being drawn (relative points). */
  draftPoints: readonly (readonly [number, number])[];
  /** Taps toggle the selection instead of replacing it (touch devices have no Shift key). */
  multi: boolean;
  defaultColor: string | undefined;
  /** Colour of the box in the picture a field lies on, if it has no colour of its own. */
  foundColors?: ReadonlyMap<string, string>;
  /** Tool `order`: position of each field (sub-item id), and which were tapped already. */
  order?: { numbers: ReadonlyMap<string, number>; placed: readonly string[] };
  defaultOpacity: number | undefined;
  /** Accessible name of the drawing area. */
  label: string;
  onDraw: (shape: 'rect' | 'ellipse', box: Box) => void;
  /** A tap on a place without a field (relative point). */
  onTap: (point: Point) => void;
  /** Tool `order`: a field was tapped. */
  onPlace: (subItemId: string) => void;
  onSelect: (ids: string[], additive: boolean) => void;
  onTransform: (id: string, box: Box, points?: Array<[number, number]>) => void;
  onPolygonPoint: (point: [number, number]) => void;
  onPolygonClose: () => void;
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
  const { t } = useTranslation();
  const helpId = useId();
  const { image, masks, selected, tool, draftPoints } = props;
  const wrapper = useRef<HTMLDivElement>(null);
  const available = useAvailableWidth(wrapper);
  const picture = useHtmlImage(props.imageUrl);
  const stage = useRef<Konva.Stage>(null);
  const layer = useRef<Konva.Layer>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  );
  const [hover, setHover] = useState<Point | null>(null);
  // Zoom and pan are view state only; stored coordinates stay relative to the image.
  const [view, setView] = useState<PanZoom>(IDENTITY);
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointers = useRef(new Map<number, Point>());
  /** Where a press on a free place began; a second finger or a drag makes it no tap. */
  const press = useRef<Point | null>(null);
  const pinch = useRef<{ distance: number; mid: Point } | null>(null);

  const ratio = image.width > 0 && image.height > 0 ? image.width / image.height : 1;
  const maxHeight = typeof window === 'undefined' ? 600 : window.innerHeight * MAX_HEIGHT_SHARE;
  const width = Math.max(1, Math.min(available, maxHeight * ratio));
  const height = width / ratio;
  const size = { width, height };
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const applyView = (next: PanZoom): void => {
    viewRef.current = next;
    setView(next);
  };

  const selectedKey = selected.join('\n');
  const onlyPolygon =
    selected.length === 1
      ? masks.find((m) => m.id === selected[0] && m.shape === 'polygon')
      : undefined;
  useEffect(() => {
    const tr = transformer.current;
    if (!tr) return;
    const ids = selectedKey === '' ? [] : selectedKey.split('\n');
    tr.nodes(
      tool === 'select' && !onlyPolygon
        ? ids.flatMap((id) => {
            const node = nodes.current.get(id);
            return node ? [node] : [];
          })
        : [],
    );
    tr.getLayer()?.batchDraw();
  }, [selectedKey, tool, masks, onlyPolygon]);

  // Ctrl + wheel (also a trackpad pinch) zooms around the pointer; needs a non-passive listener.
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      applyView(
        zoomAt(
          viewRef.current,
          Math.exp(-e.deltaY * 0.01),
          e.clientX - rect.left,
          e.clientY - rect.top,
          sizeRef.current,
        ),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [available]);

  // Pointers are forgotten on window level so a release outside the canvas is not missed.
  useEffect(() => {
    const forget = (e: PointerEvent): void => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinch.current = null;
    };
    window.addEventListener('pointerup', forget);
    window.addEventListener('pointercancel', forget);
    return () => {
      window.removeEventListener('pointerup', forget);
      window.removeEventListener('pointercancel', forget);
    };
  }, []);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = wrapper.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };

  // Capture phase: runs before Konva sees the event, so a second finger cancels the drawing.
  const onPointerDownCapture = (e: React.PointerEvent): void => {
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      pinch.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      setDraft(null);
      press.current = null;
    }
  };

  const onPointerMoveCapture = (e: React.PointerEvent): void => {
    const previous = pointers.current.get(e.pointerId);
    if (!previous) return;
    const point = local(e);
    pointers.current.set(e.pointerId, point);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let next = viewRef.current;
      if (pinch.current.distance > 0 && distance > 0) {
        next = zoomAt(next, distance / pinch.current.distance, mid.x, mid.y, sizeRef.current);
      }
      next = panBy(next, mid.x - pinch.current.mid.x, mid.y - pinch.current.mid.y, sizeRef.current);
      applyView(next);
      pinch.current = { distance, mid };
    } else if (tool === 'pan') {
      applyView(
        panBy(viewRef.current, point.x - previous.x, point.y - previous.y, sizeRef.current),
      );
    }
  };

  const relative = (): { x: number; y: number } | undefined => {
    const pos = stage.current?.getPointerPosition();
    return pos ? toRelative(pos, viewRef.current, sizeRef.current) : undefined;
  };

  const drawing = tool === 'rect' || tool === 'ellipse';

  const onDown = (e: KonvaEventObject<PointerEvent>): void => {
    if (pointers.current.size > 1) return;
    const p = relative();
    if (!p) return;
    const free = e.target === e.target.getStage() || e.target.name() === 'background';
    press.current = (drawing || tool === 'select') && free ? p : null;
    if (drawing) {
      setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    } else if (tool === 'polygon') {
      const outcome = polygonTap(draftPoints, p, viewRef.current, sizeRef.current);
      if (outcome === 'add') props.onPolygonPoint([p.x, p.y]);
      else if (outcome === 'close') props.onPolygonClose();
    }
  };
  const onMove = (): void => {
    if (pointers.current.size > 1) return;
    const p = relative();
    if (!p) return;
    if (draft) setDraft({ ...draft, x1: p.x, y1: p.y });
    else if (tool === 'polygon' && draftPoints.length > 0) setHover(p);
  };
  const onUp = (): void => {
    const pressed = press.current;
    press.current = null;
    const p = relative();
    if (
      pressed &&
      p &&
      Math.abs(p.x - pressed.x) < MIN_DRAW &&
      Math.abs(p.y - pressed.y) < MIN_DRAW
    ) {
      setDraft(null);
      props.onTap(p);
      return;
    }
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
  const commit = (mask: Mask, node: Konva.Node): void => {
    const r = node.getClientRect({
      skipStroke: true,
      skipShadow: true,
      ...(layer.current ? { relativeTo: layer.current } : {}),
    });
    node.scale({ x: 1, y: 1 });
    // A polygon node is a line at the origin; its points carry the position.
    if (mask.shape === 'polygon') node.position({ x: 0, y: 0 });
    props.onTransform(mask.id, {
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

  /**
   * Drawing without a pointer: Enter adds a field (or gives the chosen one its
   * place in the order), arrows move or resize, Page keys choose.
   */
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.altKey || e.metaKey || draftPoints.length > 0) return;
    const current = masks.findIndex((m) => m.id === selected[selected.length - 1]);
    if (e.key === 'Enter') {
      if (e.repeat) return;
      if (tool !== 'order') props.onDraw(tool === 'ellipse' ? 'ellipse' : 'rect', KEY_BOX);
      else if (masks[current]) props.onPlace(subItemIdOf(masks[current]));
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      if (masks.length === 0) return;
      const by = e.key === 'PageDown' ? 1 : -1;
      const start = current === -1 && by === -1 ? 0 : current;
      props.onSelect([masks[(start + by + masks.length) % masks.length]!.id], false);
    } else if (tool === 'order') {
      return;
    } else {
      const moved = masks
        .filter((m) => selected.includes(m.id))
        .map((m) => ({
          id: m.id,
          box: nudgeBox({ x: m.x, y: m.y, w: m.w, h: m.h }, e.key, {
            resize: e.shiftKey,
            fine: e.ctrlKey,
          }),
        }));
      if (moved.every((m) => !m.box)) return;
      for (const m of moved) if (m.box) props.onTransform(m.id, m.box);
    }
    e.preventDefault();
  };
  const percent = (n: number): number => Math.round(n * 100);
  const chosen = selected.length === 1 ? masks.findIndex((m) => m.id === selected[0]) : -1;
  const chosenMask = masks[chosen];

  const common = (m: Mask) => ({
    fill: m.color ?? props.defaultColor ?? props.foundColors?.get(m.id) ?? FILL,
    opacity: m.opacity ?? props.defaultOpacity ?? DEFAULT_OPACITY,
    stroke: m.group ? groupColor(m.group) : STROKE,
    strokeWidth: m.group ? 4 : 2,
    strokeScaleEnabled: false,
    listening: tool === 'select' || tool === 'order',
    draggable: tool === 'select',
    ref: (node: Konva.Node | null) => {
      if (node) nodes.current.set(m.id, node);
      else nodes.current.delete(m.id);
    },
    onPointerDown: (e: KonvaEventObject<PointerEvent>) => {
      if (pointers.current.size > 1) return;
      e.cancelBubble = true;
      if (tool === 'order') {
        props.onPlace(subItemIdOf(m));
        return;
      }
      props.onSelect([m.id], props.multi || e.evt.shiftKey);
    },
    onDragEnd: (e: KonvaEventObject<DragEvent>) => commit(m, e.target),
    onTransformEnd: (e: KonvaEventObject<Event>) => commit(m, e.target),
  });

  // Around a small box eight large handles would hide what is being edited.
  const smallSelection = masks.some(
    (m) =>
      selected.includes(m.id) && Math.min(m.w * width, m.h * height) * view.scale < SMALL_FIELD,
  );
  const handleRadius = HANDLE_RADIUS / view.scale;
  const stageDraft = draftPoints.map(([px, py]) => [px * width, py * height] as const);
  const cursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'pointer' : 'crosshair';

  const zoomButton = (
    key: 'in' | 'out' | 'reset',
    icon: 'zoomIn' | 'zoomOut' | 'maximize',
    onClick: () => void,
    disabled: boolean,
  ) => (
    <button
      type="button"
      aria-label={t(`cardTypes.image-occlusion.zoom.${key}`)}
      title={t(`cardTypes.image-occlusion.zoom.${key}`)}
      disabled={disabled}
      className="ka-row-tool"
      onClick={onClick}
    >
      <Icon name={icon} size={24} />
    </button>
  );
  const centre = { x: width / 2, y: height / 2 };

  return (
    <div className="w-full">
      <div
        ref={wrapper}
        role="application"
        tabIndex={0}
        aria-label={props.label}
        aria-describedby={helpId}
        onKeyDown={onKeyDown}
        data-testid="io-canvas"
        data-zoom={view.scale.toFixed(2)}
        className="w-full overflow-hidden"
        style={{ touchAction: 'none', cursor }}
        onPointerDownCapture={onPointerDownCapture}
        onPointerMoveCapture={onPointerMoveCapture}
      >
        {available > 0 ? (
          <Stage
            ref={stage}
            width={width}
            height={height}
            scaleX={view.scale}
            scaleY={view.scale}
            x={view.x}
            y={view.y}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          >
            <Layer ref={layer}>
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
              {tool === 'polygon' && stageDraft.length > 0 ? (
                <>
                  <Line
                    points={[
                      ...stageDraft.flatMap(([px, py]) => [px, py]),
                      ...(hover ? [hover.x * width, hover.y * height] : []),
                    ]}
                    stroke={STROKE}
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                    dash={[6, 4]}
                    listening={false}
                  />
                  {stageDraft.map(([px, py], i) => (
                    <Circle
                      key={`${i}:${px}:${py}`}
                      x={px}
                      y={py}
                      radius={
                        i === 0 && stageDraft.length >= 3 ? handleRadius * 1.4 : handleRadius * 0.7
                      }
                      fill={i === 0 ? STROKE : '#fff'}
                      stroke={STROKE}
                      strokeWidth={2}
                      strokeScaleEnabled={false}
                      listening={false}
                    />
                  ))}
                </>
              ) : null}
              {tool === 'select' && onlyPolygon
                ? (onlyPolygon.points ?? []).map(([px, py], i) => (
                    <Circle
                      key={`${onlyPolygon.id}:${i}`}
                      x={px * width}
                      y={py * height}
                      radius={handleRadius}
                      fill="#fff"
                      stroke={STROKE}
                      strokeWidth={2}
                      strokeScaleEnabled={false}
                      draggable
                      onPointerDown={(e: KonvaEventObject<PointerEvent>) => {
                        e.cancelBubble = true;
                      }}
                      onDragEnd={(e: KonvaEventObject<DragEvent>) => {
                        const points = (onlyPolygon.points ?? []).map((old, j): [number, number] =>
                          j === i
                            ? [e.target.x() / width, e.target.y() / height]
                            : [old[0], old[1]],
                        );
                        props.onTransform(onlyPolygon.id, polygonBounds(points), points);
                      }}
                    />
                  ))
                : null}
              {tool === 'order'
                ? masks.map((m) => {
                    const id = subItemIdOf(m);
                    const n = props.order?.numbers.get(id);
                    if (n === undefined) return null;
                    const done = props.order?.placed.includes(id) ?? false;
                    // thin fields (lines of a box) get smaller numbers, so they stay apart
                    const radius =
                      Math.min(NUMBER_RADIUS, Math.max(5, (m.h * height * view.scale) / 2)) /
                      view.scale;
                    const x = (m.x + m.w / 2) * width;
                    const y = (m.y + m.h / 2) * height;
                    return (
                      <Fragment key={m.id}>
                        <Circle
                          x={x}
                          y={y}
                          radius={radius}
                          fill={done ? NUMBER_DONE : '#fff'}
                          stroke={NUMBER_DONE}
                          strokeWidth={2}
                          strokeScaleEnabled={false}
                          listening={false}
                        />
                        <Text
                          x={x - radius}
                          y={y - radius}
                          width={radius * 2}
                          height={radius * 2}
                          align="center"
                          verticalAlign="middle"
                          fontSize={radius * 1.05}
                          fontStyle="bold"
                          fill={done ? '#fff' : NUMBER_DONE}
                          text={String(n)}
                          listening={false}
                        />
                      </Fragment>
                    );
                  })
                : null}
              <Transformer
                ref={transformer}
                rotateEnabled={false}
                flipEnabled={false}
                keepRatio={false}
                anchorSize={smallSelection ? 10 : 16}
                {...(smallSelection ? { enabledAnchors: CORNERS, padding: 4 } : {})}
                ignoreStroke
                boundBoxFunc={(oldBox, newBox) =>
                  newBox.width < 8 || newBox.height < 8 ? oldBox : newBox
                }
              />
            </Layer>
          </Stage>
        ) : null}
      </div>
      <div
        role="group"
        aria-label={t('cardTypes.image-occlusion.zoom.label')}
        className="mt-1 flex justify-end gap-1"
      >
        {zoomButton(
          'in',
          'zoomIn',
          () => applyView(zoomAt(view, ZOOM_STEP, centre.x, centre.y, size)),
          view.scale >= MAX_SCALE,
        )}
        {zoomButton(
          'out',
          'zoomOut',
          () => applyView(zoomAt(view, 1 / ZOOM_STEP, centre.x, centre.y, size)),
          view.scale <= 1,
        )}
        {zoomButton('reset', 'maximize', () => applyView(IDENTITY), view.scale === 1)}
      </div>
      <p id={helpId} className="ka-keyboard-only mt-1 text-sm text-secondary">
        {t('cardTypes.image-occlusion.keys')}
      </p>
      <p role="status" className="sr-only">
        {chosenMask
          ? t('cardTypes.image-occlusion.position', {
              n: chosen + 1,
              total: masks.length,
              x: percent(chosenMask.x),
              y: percent(chosenMask.y),
              w: percent(chosenMask.w),
              h: percent(chosenMask.h),
            })
          : ''}
      </p>
    </div>
  );
}
