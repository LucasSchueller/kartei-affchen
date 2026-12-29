import { useId, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  flowLinks,
  flowLook,
  flowOutline,
  flowPaths,
  flowSheetLines,
  stripeWidth,
  type FlowBox,
  type FlowFields,
  type FlowOriginal as Sheet,
  type FlowPoint,
} from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { Markdown } from '../free-text/shared';
import '../image-occlusion/io.css';
import { usePanZoom } from '../shared/usePanZoom';
import type { ReviewProps } from '../types';
import { FlowBoxFrame, groundOf, type FlowBoxState } from './FlowBoxBody';

/** The sheet is always drawn this wide and then scaled, whatever unit its places are given in. */
const DRAWN = 1000;
const TEXT_SIZE = 18;
const LINE_WIDTH = 1.8;
const SHEET_INK = '#000000';
/** Letters below this size on screen are repeated larger in a bubble. */
const READABLE_FONT = 12;
/** Smallest share of the wanted size a text may shrink to so that it fits its box. */
const MIN_FIT = 0.4;

const path = (points: readonly FlowPoint[]) => `M${points.map((p) => p.join(' ')).join('L')}`;

/** Arrow head at the end of a line, in the direction of its last piece. */
function head(points: readonly FlowPoint[], width: number): string {
  const end = points.at(-1)!;
  const from = points.findLast((p) => Math.hypot(p[0] - end[0], p[1] - end[1]) > 0.5) ?? end;
  const angle = Math.atan2(end[1] - from[1], end[0] - from[0]);
  const [length, half] = [9 + 2 * width, 4 + width];
  const corner = (side: number): FlowPoint => [
    end[0] - length * Math.cos(angle) - side * half * Math.sin(angle),
    end[1] - length * Math.sin(angle) + side * half * Math.cos(angle),
  ];
  return `${path([end, corner(1), corner(-1)])}Z`;
}

/** The chart in units of the drawing. */
function scaled(fields: FlowFields, sheet: Sheet): { boxes: FlowBox[]; sheet: Sheet; k: number } {
  const k = DRAWN / sheet.w;
  const point = ([x, y]: FlowPoint): FlowPoint => [x * k, y * k];
  const width = (w: number | undefined) => (w === undefined ? {} : { width: w * k });
  return {
    k,
    sheet: {
      ...sheet,
      w: DRAWN,
      h: sheet.h * k,
      lines: (sheet.lines ?? []).map((l) => ({
        ...l,
        points: l.points.map(point),
        ...width(l.width),
      })),
    },
    boxes: fields.boxes.map((b) => ({
      ...b,
      ...(b.borderWidth === undefined ? {} : { borderWidth: b.borderWidth * k }),
      at: { x: b.at!.x * k, y: b.at!.y * k, w: b.at!.w * k, h: b.at!.h * k },
      ...(b.next
        ? {
            next: b.next.map((l) => ({
              ...l,
              ...(l.via ? { via: l.via.map(point) } : {}),
              ...(l.end ? { end: point(l.end) } : {}),
              ...(l.labelAt ? { labelAt: point(l.labelAt) } : {}),
              ...width(l.width),
            })),
          }
        : {}),
    })),
  };
}

/** Text that shrinks until it fits its box; how much room it takes depends on the font. */
function Fitted({
  source,
  size,
  hidden,
  resolveMedia,
}: {
  source: string;
  size: number;
  hidden: boolean;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const text = el.firstElementChild as HTMLElement | null;
      if (!text) return;
      let share = 1;
      const fits = () =>
        text.offsetHeight <= el.clientHeight + 1 && text.scrollWidth <= el.clientWidth + 1;
      el.style.fontSize = `${String(size)}px`;
      while (!fits() && share > MIN_FIT) {
        share -= 0.04;
        el.style.fontSize = `${String(size * share)}px`;
      }
    };
    fit();
    // The font of the sheet may arrive later than the first drawing.
    const { fonts } = document as { fonts?: FontFaceSet };
    let live = true;
    void fonts?.ready.then(() => {
      if (live) fit();
    });
    return () => {
      live = false;
    };
  }, [source, size]);
  return (
    <div
      ref={ref}
      className="ka-sheet-text"
      data-covered={hidden || undefined}
      aria-hidden={hidden}
    >
      <Markdown source={source} resolveMedia={resolveMedia} />
    </div>
  );
}

function SheetBox({
  box,
  n,
  state,
  textSize,
  lineWidth,
  ways,
  onTap,
  resolveMedia,
}: {
  box: FlowBox;
  n: number;
  state: FlowBoxState;
  textSize: number;
  lineWidth: number;
  /** Where the box leads to, for those who do not see the lines. */
  ways: string[];
  onTap: () => void;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}) {
  const look = flowLook(box);
  const at = box.at!;
  const width = box.borderWidth ?? lineWidth * look.borderScale;
  // A thick border grows inwards, so that arrows still end at the edge of the box.
  const inset = Math.max(0, Math.min((width - lineWidth) / 2, at.w / 4, at.h / 4));
  const inner = { x: inset, y: inset, w: at.w - 2 * inset, h: at.h - 2 * inset };
  const outline = `${path(flowOutline(look.shape, inner, box.points))}Z`;
  const stripe = look.shape === 'striped' ? stripeWidth(inner, DRAWN) : 0;
  const side =
    look.shape === 'striped'
      ? stripe + 2
      : look.shape === 'hexagon'
        ? Math.min(0.08 * at.w, 0.3 * at.h)
        : look.shape === 'ellipse' || look.shape === 'diamond'
          ? 0.1 * at.w
          : 3;
  const gradient = `flow-${useId()}`;
  const style = {
    left: at.x,
    top: at.y,
    width: at.w,
    height: at.h,
    padding: `${String(inset + 1.5)}px ${String(side)}px`,
    ...groundOf(look.color, SHEET_INK),
    ...(look.textColor === undefined ? {} : { '--flow-ink': look.textColor }),
  } as CSSProperties;
  return (
    <FlowBoxFrame
      box={box}
      n={n}
      state={state}
      className="ka-sheet-box"
      style={style}
      onTap={onTap}
      before={
        <svg className="ka-sheet-shape" aria-hidden="true">
          {look.color !== undefined && look.colorTo !== undefined && (
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={look.color} />
              <stop offset="1" stopColor={look.colorTo} />
            </linearGradient>
          )}
          <path
            className="ka-sheet-outline"
            d={outline}
            fill={look.colorTo === undefined ? (look.color ?? 'none') : `url(#${gradient})`}
            stroke={look.border}
            strokeWidth={width}
            {...(look.dashed ? { strokeDasharray: '20 8' } : {})}
          />
          {stripe > 0 && (
            <path
              d={`M${String(stripe)} ${String(inset)}V${String(at.h - inset)}M${String(at.w - stripe)} ${String(inset)}V${String(at.h - inset)}`}
              stroke={look.border}
              strokeWidth={width}
            />
          )}
          <path className="ka-sheet-ring" d={outline} />
        </svg>
      }
      text={
        <div className="ka-sheet-place" data-align={look.align} data-valign={look.valign}>
          <Fitted
            source={box.text}
            size={textSize}
            hidden={!state.open}
            resolveMedia={resolveMedia}
          />
          {state.open &&
            ways.map((way) => (
              <span key={way} className="sr-only">
                {way}
              </span>
            ))}
        </div>
      }
    />
  );
}

export interface FlowOriginalProps {
  fields: FlowFields;
  sheet: Sheet & { background: string };
  stateOf: (box: FlowBox) => FlowBoxState;
  onTap: (id: string) => void;
  spotlight: string | null;
  onSpotlight: (id: string | null) => void;
  large: boolean;
  onLarge: (large: boolean) => void;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}

/** The chart as in the original: every box and line at its place, to zoom and to move. */
export function FlowOriginal({
  fields,
  sheet: original,
  stateOf,
  onTap,
  spotlight,
  onSpotlight,
  large,
  onLarge,
  resolveMedia,
}: FlowOriginalProps) {
  const { t } = useTranslation();
  const { boxes, sheet, k } = useMemo(() => scaled(fields, original), [fields, original]);
  const paths = useMemo(() => flowPaths(boxes, sheet, (i) => flowLinks(boxes, i)), [boxes, sheet]);
  const ratio = sheet.w / sheet.h;
  const { frameRef, transform, size, gliding, reset, handlers } = usePanZoom({ ratio });
  const zoomed = transform.scale > 1;
  const fit = size.width > 0 ? size.width / DRAWN : 1;
  const textSize = original.textSize === undefined ? TEXT_SIZE : original.textSize * k;
  const lineWidth = original.lineWidth === undefined ? LINE_WIDTH : original.lineWidth * k;
  // Frames and areas come first, so they never cover a box they surround.
  const order = boxes
    .map((box, i) => ({ box, n: i + 1 }))
    .sort((a, b) => Number(b.box.loose ?? false) - Number(a.box.loose ?? false));

  /** The lines in words; a way that simply leads to the next box needs none. */
  const waysOf = (index: number): string[] =>
    flowLinks(boxes, index).flatMap((link) => {
      const target = boxes.findIndex((b) => b.id === link.to);
      const label = link.label?.trim() ?? '';
      if (target === -1 || (label === '' && target === index + 1)) return [];
      const key = target < index ? (label ? 'backLabel' : 'back') : 'way';
      return [t(`cardTypes.flow.${key}`, { n: target + 1, label }).trim()];
    });

  const bubble = () => {
    const box = boxes.find((b) => b.id === spotlight);
    if (!box?.at || !stateOf(box).open || box.text.trim() === '') return null;
    const scale = fit * transform.scale;
    if ((box.textSize === undefined ? textSize : box.textSize * k) * scale >= READABLE_FONT) {
      return null;
    }
    const frameHeight = frameRef.current?.clientHeight ?? 0;
    const top = transform.y + box.at.y * scale;
    const bottom = top + box.at.h * scale;
    const below = frameHeight - bottom >= top;
    return (
      <div
        className="ka-sheet-bubble"
        style={below ? { top: bottom + 8 } : { bottom: frameHeight - top + 8 }}
        aria-hidden="true"
        data-testid="flow-bubble"
        data-pan-ignore
        onClick={(e) => {
          e.stopPropagation();
          onSpotlight(null);
        }}
      >
        <Markdown source={box.text} resolveMedia={resolveMedia} />
      </div>
    );
  };

  const largeLabel = t(large ? 'cardTypes.flow.closeLarge' : 'cardTypes.flow.openLarge');
  return (
    <div className={large ? 'io-picture io-picture--large' : 'io-picture ka-sheet'}>
      <div
        ref={frameRef}
        className="io-frame"
        style={
          {
            '--io-ratio': ratio,
            ...(zoomed || large ? {} : { touchAction: 'pan-y' }),
          } as CSSProperties
        }
        {...handlers}
        onClick={(e) => {
          if (!(e.target as Element).closest('[data-pan-ignore]')) onSpotlight(null);
        }}
        data-testid="flow-original"
      >
        <div
          className={gliding ? 'io-stage io-stage--glide' : 'io-stage'}
          style={{
            transform: `translate(${String(transform.x)}px, ${String(transform.y)}px) scale(${String(transform.scale)})`,
            ...(size.width > 0 ? { width: size.width, height: size.height } : {}),
          }}
        >
          <div
            className="ka-sheet-page"
            style={{
              width: sheet.w,
              height: sheet.h,
              background: original.background,
              transform: `scale(${String(fit)})`,
            }}
          >
            <svg className="ka-sheet-lines" aria-hidden="true">
              {[...paths, ...flowSheetLines(sheet)].map(
                ({ key, points, color, width = lineWidth, dashed, arrow }) =>
                  points.length > 1 && (
                    <g key={key} stroke={color} fill={color}>
                      <path
                        d={path(points)}
                        fill="none"
                        strokeWidth={width}
                        {...(dashed ? { strokeDasharray: '10 6' } : {})}
                      />
                      {arrow && <path d={head(points, width)} stroke="none" />}
                    </g>
                  ),
              )}
            </svg>
            {order.map(({ box, n }) => (
              <SheetBox
                key={box.id}
                box={box}
                n={n}
                state={stateOf(box)}
                textSize={box.textSize === undefined ? textSize : box.textSize * k}
                lineWidth={lineWidth}
                ways={waysOf(n - 1)}
                onTap={() => {
                  onTap(box.id);
                  onSpotlight(box.id);
                }}
                resolveMedia={resolveMedia}
              />
            ))}
            {paths.map(
              (p) =>
                p.label !== '' && (
                  <span
                    key={p.key}
                    aria-hidden="true"
                    className="ka-sheet-label"
                    style={{
                      left: p.labelAt[0],
                      top: p.labelAt[1],
                      fontSize: textSize,
                      background: original.background,
                    }}
                  >
                    {p.label}
                  </span>
                ),
            )}
          </div>
        </div>
        {bubble()}
      </div>
      <span className="ka-sheet-tools">
        {zoomed && (
          <button
            type="button"
            className="ka-btn ka-btn--glass ka-btn--icon"
            onClick={reset}
            aria-label={t('cardTypes.flow.zoomReset')}
            title={t('cardTypes.flow.zoomReset')}
          >
            <Icon name="zoomOut" size={20} />
          </button>
        )}
        <button
          type="button"
          className="ka-btn ka-btn--glass ka-btn--icon"
          onClick={() => onLarge(!large)}
          aria-label={largeLabel}
          title={largeLabel}
        >
          <Icon name={large ? 'x' : 'maximize'} size={20} />
        </button>
      </span>
    </div>
  );
}
