import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { polygonBounds, type IoFields, type IoSubItem, type Mask } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { fitFont, nearestMask } from './layout';
import { usePanZoom } from './usePanZoom';

export interface FieldView {
  item: IoSubItem;
  /** 1-based position, used in the accessible name when there is no answer text. */
  n: number;
  hasAnswer: boolean;
  state: 'hidden' | 'open';
  failed: boolean;
  previous: boolean;
  /** The guessed field of a guess-one card. */
  target: boolean;
  /** Not the target of a guess-one card: only there for orientation. */
  neutral: boolean;
}

/** Writing below this height on screen is repeated larger in a bubble. */
const READABLE_PX = 24;
/** A tap this close to a small field still means the field. */
const NEAR_PX = 12;
const BUBBLE_MAX_WIDTH = 240;
const BUBBLE_LINE = 28;

function bounds(mask: Mask) {
  return mask.shape === 'polygon' ? polygonBounds(mask.points ?? []) : mask;
}

/** The shape in picture units, so round corners stay round in wide pictures. */
function Shape({ mask, ratio, className }: { mask: Mask; ratio: number; className: string }) {
  const common = { className, 'data-mask': mask.id };
  if (mask.shape === 'ellipse') {
    return (
      <ellipse
        {...common}
        cx={(mask.x + mask.w / 2) * ratio}
        cy={mask.y + mask.h / 2}
        rx={(mask.w / 2) * ratio}
        ry={mask.h / 2}
      />
    );
  }
  if (mask.shape === 'polygon') {
    const points = (mask.points ?? []).map(([x, y]) => `${x * ratio},${y}`).join(' ');
    return <polygon {...common} points={points} />;
  }
  const w = mask.w * ratio;
  return (
    <rect
      {...common}
      x={mask.x * ratio}
      y={mask.y}
      width={w}
      height={mask.h}
      rx={Math.min(0.02, w * 0.3, mask.h * 0.3)}
    />
  );
}

function pct(n: number): string {
  return `${n * 100}%`;
}

export interface IoPictureProps {
  fields: IoFields;
  views: readonly FieldView[];
  url: string;
  ratio: number;
  nameOf: (v: FieldView) => string;
  onActivate: (v: FieldView) => void;
  /** Mask whose answer is shown larger next to it. */
  spotlight: string | null;
  onSpotlight: (maskId: string | null) => void;
  /** Fills the screen; the button then closes it instead of opening it. */
  large: boolean;
  onLarge: (large: boolean) => void;
}

/** The picture with its stickers: tap, zoom and pan. */
export function IoPicture({
  fields,
  views,
  url,
  ratio,
  nameOf,
  onActivate,
  spotlight,
  onSpotlight,
  large,
  onLarge,
}: IoPictureProps) {
  const { t } = useTranslation();
  const maskOf = (id: string) => fields.masks.find((m) => m.id === id);

  const maskNear = (point: { x: number; y: number }): string | undefined =>
    nearestMask(
      fields.masks.map((m) => ({ id: m.id, box: bounds(m) })),
      point,
      transform,
      size,
      NEAR_PX,
    );
  const { frameRef, transform, size, reset, handlers } = usePanZoom({
    ratio,
    enlarged: large,
    actsAt: (point) => maskNear(point) !== undefined,
  });
  const zoomed = transform.scale > 1;

  const activate = (v: FieldView, maskId: string) => {
    onActivate(v);
    onSpotlight(v.neutral ? null : maskId);
  };

  const onFrameClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('[data-field], button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = maskNear({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    const v = id === undefined ? undefined : views.find((f) => f.item.maskIds.includes(id));
    if (v && id !== undefined) activate(v, id);
    else onSpotlight(null);
  };

  const onKey = (v: FieldView) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate(v, v.item.maskIds[0] ?? '');
    }
  };

  const classOf = (v: FieldView) =>
    [
      'io-field',
      v.state === 'open' ? 'io-field--open' : 'io-field--hidden',
      v.neutral && v.state === 'hidden' ? 'io-field--neutral' : '',
      v.target && v.state === 'hidden' ? 'io-field--target' : '',
      v.previous && v.state === 'hidden' ? 'io-field--previous' : '',
      v.state === 'open' && !v.neutral ? 'io-field--answer' : '',
      v.failed ? 'io-field--failed' : '',
    ]
      .filter(Boolean)
      .join(' ');

  const bubble = () => {
    const mask = spotlight === null ? undefined : maskOf(spotlight);
    const view = views.find((v) => mask && v.item.maskIds.includes(mask.id));
    if (!mask || view?.state !== 'open') return null;
    const box = bounds(mask);
    const answer = (mask.answer ?? '').trim();
    const width = box.w * size.width;
    const height = box.h * size.height;
    if (height * transform.scale >= READABLE_PX) return null;
    // Without an answer text the writing in the picture itself is magnified.
    const k = Math.min(4, BUBBLE_LINE / height, BUBBLE_MAX_WIDTH / width);
    if (answer === '' && !(Number.isFinite(k) && k > 0)) return null;
    const frame = frameRef.current;
    const frameWidth = frame?.clientWidth ?? 0;
    const frameHeight = frame?.clientHeight ?? 0;
    const x = transform.x + (box.x + box.w / 2) * size.width * transform.scale;
    const top = transform.y + box.y * size.height * transform.scale;
    const bottom = top + height * transform.scale;
    if (x < 0 || x > frameWidth || bottom < 0 || top > frameHeight) return null;
    const right = x > frameWidth / 2;
    const below = bottom + 64 < frameHeight;
    const edge = Math.max(8, (right ? frameWidth - x : x) - 48);
    const style: CSSProperties = {
      [right ? 'right' : 'left']: edge,
      ...(below ? { top: bottom + 10 } : { bottom: frameHeight - top + 10 }),
      '--io-tip': `${(right ? frameWidth - x : x) - edge - 6}px`,
    } as CSSProperties;
    return (
      <div
        className={`io-bubble${right ? ' io-bubble--right' : ''}${below ? '' : ' io-bubble--above'}`}
        style={style}
        aria-hidden="true"
        data-testid="io-bubble"
      >
        {answer !== '' ? (
          answer
        ) : (
          <span
            className="io-bubble__crop"
            style={{
              width: width * k,
              height: height * k,
              backgroundImage: `url("${url}")`,
              backgroundSize: `${size.width * k}px ${size.height * k}px`,
              backgroundPosition: `${-box.x * size.width * k}px ${-box.y * size.height * k}px`,
            }}
          />
        )}
      </div>
    );
  };

  const stageStyle = {
    transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
    ...(size.width > 0 ? { width: size.width, height: size.height } : {}),
    '--io-unzoom': 1 / transform.scale,
  } as CSSProperties;
  const defaults = fields.style;

  return (
    <div
      ref={frameRef}
      className={large ? 'io-frame io-frame--large' : 'io-frame'}
      style={large ? undefined : ({ '--io-ratio': ratio } as CSSProperties)}
      {...handlers}
      onClick={onFrameClick}
      data-testid="io-frame"
    >
      <div className="io-stage" style={stageStyle} data-testid="io-stage">
        <img src={url} alt={t('cardTypes.image-occlusion.review.imageAlt')} draggable={false} />
        <svg className="io-svg" viewBox={`0 0 ${ratio} 1`} preserveAspectRatio="none">
          {views.map((v) => {
            const first = maskOf(v.item.maskIds[0] ?? '');
            const style = {
              '--io-fill': first?.color ?? defaults?.color,
              '--io-opacity': first?.opacity ?? defaults?.opacity,
            } as CSSProperties;
            return (
              <g
                key={v.item.id}
                role="button"
                tabIndex={0}
                data-field={v.item.id}
                aria-label={nameOf(v)}
                className={classOf(v)}
                style={style}
                onClick={(e) => {
                  const id = (e.target as Element).getAttribute('data-mask');
                  activate(v, id ?? v.item.maskIds[0] ?? '');
                }}
                onKeyDown={onKey(v)}
              >
                {v.item.maskIds.map((id) => {
                  const mask = maskOf(id);
                  return mask ? (
                    <Shape key={id} mask={mask} ratio={ratio} className="io-shape" />
                  ) : null;
                })}
              </g>
            );
          })}
          {/* The sticker that comes off: decoration above the opened field. */}
          <g aria-hidden="true">
            {views
              .filter((v) => v.state === 'open' && !v.neutral)
              .flatMap((v) => v.item.maskIds)
              .map((id) => {
                const mask = maskOf(id);
                return mask ? (
                  <Shape key={id} mask={mask} ratio={ratio} className="io-peel" />
                ) : null;
              })}
          </g>
        </svg>
        {views.map((v) =>
          v.item.maskIds.map((id, i) => {
            const mask = maskOf(id);
            if (!mask) return null;
            const b = bounds(mask);
            const box: CSSProperties = {
              left: pct(b.x),
              top: pct(b.y),
              width: pct(b.w),
              height: pct(b.h),
            };
            const answer = (mask.answer ?? '').trim();
            const hint = (mask.hint ?? '').trim();
            const text = v.state === 'open' ? answer : v.target ? hint || '?' : '';
            const font = fitFont(text, b.w * size.width, b.h * size.height);
            return (
              <div key={id} aria-hidden="true">
                {text !== '' && (
                  <span
                    className={
                      v.state === 'hidden'
                        ? 'io-label io-label--ask'
                        : `io-label${v.failed ? ' io-label--failed' : v.neutral ? '' : ' io-label--answer'}`
                    }
                    style={{ ...box, ...(font === undefined ? {} : { fontSize: font }) }}
                  >
                    <span>{text}</span>
                  </span>
                )}
                {v.failed && (
                  <span className="io-badge io-badge--failed" style={box} data-testid="io-mark">
                    <span>
                      <Icon name="x" size={12} />
                    </span>
                  </span>
                )}
                {i === 0 && v.previous && v.state === 'hidden' && (
                  <span className="io-badge io-badge--previous" style={box}>
                    <span />
                  </span>
                )}
              </div>
            );
          }),
        )}
      </div>
      {bubble()}
      <div className="io-tools">
        {zoomed && (
          <button
            type="button"
            className="ka-btn ka-btn--glass ka-btn--icon"
            onClick={reset}
            aria-label={t('cardTypes.image-occlusion.review.zoomReset')}
            title={t('cardTypes.image-occlusion.review.zoomReset')}
          >
            <Icon name="zoomOut" size={20} />
          </button>
        )}
        {(large || !zoomed) && (
          <button
            type="button"
            className="ka-btn ka-btn--glass ka-btn--icon"
            onClick={() => onLarge(!large)}
            aria-label={t(
              large
                ? 'cardTypes.image-occlusion.review.closeLarge'
                : 'cardTypes.image-occlusion.review.openLarge',
            )}
            title={t(
              large
                ? 'cardTypes.image-occlusion.review.closeLarge'
                : 'cardTypes.image-occlusion.review.openLarge',
            )}
          >
            <Icon name={large ? 'x' : 'maximize'} size={20} />
          </button>
        )}
      </div>
    </div>
  );
}
