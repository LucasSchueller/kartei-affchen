import { useEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { polygonBounds, type IoFields, type IoSubItem, type Mask } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { fitFont, nearestMask, overlaps } from './layout';
import type { Look } from './looks';
import { usePanZoom } from '../shared/usePanZoom';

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

/** Letters below this size on screen are repeated larger in a bubble. */
const READABLE_FONT = 12;
/** Writing in the picture counts as small when its box is narrower than this on screen. */
const READABLE_WIDTH = 150;
/** A tap this close to a small field still means the field. */
const NEAR_PX = 12;
const BUBBLE_WIDTH = 300;
const BUBBLE_HEIGHT = 200;
/** Padding and border of the bubble around a magnified crop, both sides together. */
const BUBBLE_FRAME = 8;
const BUBBLE_ZOOM = 4;

function bounds(mask: Mask) {
  return mask.shape === 'polygon' ? polygonBounds(mask.points ?? []) : mask;
}

/** The shape in picture units, so round corners stay round in wide pictures. */
function Shape({
  mask,
  ratio,
  className,
  sharp,
}: {
  mask: Mask;
  ratio: number;
  className: string;
  /** Covers a box of the picture exactly, so its corners stay corners. */
  sharp: boolean;
}) {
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
      rx={sharp ? 0 : Math.min(0.02, w * 0.3, mask.h * 0.3)}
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
  looks: ReadonlyMap<string, Look>;
  /** False until the look of the stickers is known; the picture stays invisible that long. */
  ready: boolean;
  nameOf: (v: FieldView) => string;
  onActivate: (v: FieldView) => void;
  /** Mask whose answer is shown larger next to it. */
  spotlight: string | null;
  onSpotlight: (maskId: string | null) => void;
  /** Heading of the card; stands in one row with the buttons. */
  header?: ReactNode;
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
  looks,
  ready,
  nameOf,
  onActivate,
  spotlight,
  onSpotlight,
  header,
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
  const { frameRef, transform, size, gliding, reset, focusOn, handlers } = usePanZoom({
    ratio,
    actsAt: (point) => maskNear(point) !== undefined,
  });
  const zoomed = transform.scale > 1;

  // The large view opens whole and then moves to the asked place, so its surroundings are known.
  const target = views.find((v) => v.target)?.item.maskIds[0];
  const start = useRef(large ? target : undefined);
  const measured = size.width > 0;
  useEffect(() => {
    const mask = maskOf(start.current ?? '');
    if (!mask || !measured) return;
    const id = window.setTimeout(() => {
      start.current = undefined;
      focusOn(bounds(mask));
    }, 350);
    return () => window.clearTimeout(id);
    // Runs once, as soon as the picture has a size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured, focusOn]);

  const next = views.find((v) => v.state === 'hidden' && !v.neutral && !v.target);
  const explore = views.every((v) => !v.neutral && !v.target);
  const openNext = () => {
    const mask = maskOf(next?.item.maskIds[0] ?? '');
    if (!ready || !next || !mask) return;
    activate(next, mask.id);
    if (large || zoomed) focusOn(bounds(mask));
  };

  const activate = (v: FieldView, maskId: string) => {
    onActivate(v);
    onSpotlight(v.neutral ? null : maskId);
  };

  const onFrameClick = (e: MouseEvent<HTMLDivElement>) => {
    // Until the picture is examined nothing is visible that could be tapped on purpose.
    if (!ready) return;
    if (e.target instanceof Element && e.target.closest('[data-field]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = maskNear({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    const v = id === undefined ? undefined : views.find((f) => f.item.maskIds.includes(id));
    if (!v || id === undefined) onSpotlight(null);
    // Beside an open field: shows its answer, but only a tap on the field itself marks it.
    else if (v.state === 'open') onSpotlight(v.neutral ? null : id);
    else activate(v, id);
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
      looks.get(v.item.maskIds[0] ?? '')?.color === undefined ? '' : 'io-field--colored',
      v.state === 'open' ? 'io-field--open' : 'io-field--hidden',
      v.neutral && v.state === 'hidden' ? 'io-field--neutral' : '',
      v.target && v.state === 'hidden' ? 'io-field--target' : '',
      v.previous && v.state === 'hidden' ? 'io-field--previous' : '',
      v.state === 'open' && !v.neutral ? 'io-field--answer' : '',
      v.failed ? 'io-field--failed' : '',
    ]
      .filter(Boolean)
      .join(' ');

  const styleOf = (v: FieldView) => {
    const first = maskOf(v.item.maskIds[0] ?? '');
    return {
      '--io-fill': looks.get(first?.id ?? '')?.color,
      '--io-opacity': first?.opacity ?? fields.style?.opacity,
    } as CSSProperties;
  };

  const bubble = () => {
    const mask = spotlight === null ? undefined : maskOf(spotlight);
    const view = views.find((v) => mask && v.item.maskIds.includes(mask.id));
    if (!mask || view?.state !== 'open') return null;
    const box = bounds(mask);
    const answer = (mask.answer ?? '').trim();
    const width = box.w * size.width;
    const height = box.h * size.height;
    // The writing in the picture may differ from the answer text ("Step 3"), so that is always said.
    const small = looks.get(mask.id)?.writing
      ? answer !== '' || width * transform.scale < READABLE_WIDTH
      : answer !== '' && (fitFont(answer, width, height) ?? 0) * transform.scale < READABLE_FONT;
    // Without an answer text the writing in the picture itself is magnified.
    const k = Math.min(BUBBLE_ZOOM, BUBBLE_WIDTH / width, BUBBLE_HEIGHT / height);
    if (!small || (answer === '' && !(k > transform.scale * 1.3))) return null;
    const frame = frameRef.current;
    const frameWidth = frame?.clientWidth ?? 0;
    const frameHeight = frame?.clientHeight ?? 0;
    const x = transform.x + (box.x + box.w / 2) * size.width * transform.scale;
    const top = transform.y + box.y * size.height * transform.scale;
    const bottom = top + height * transform.scale;
    if (x < 0 || bottom < 0 || x > frameWidth || top > frameHeight) return null;
    const right = x > frameWidth / 2;
    const below = frameHeight - bottom >= top;
    // Close to its field, but never past the other side of a narrow screen.
    const wide = answer === '' ? width * k + BUBBLE_FRAME : 0;
    const edge = Math.max(8, Math.min((right ? frameWidth - x : x) - 48, frameWidth - wide - 8));
    const style: Record<string, string | number> = {
      [right ? 'right' : 'left']: edge,
      ...(below ? { top: bottom + 10 } : { bottom: frameHeight - top + 10 }),
      ...(answer === '' ? {} : { maxWidth: Math.min(BUBBLE_WIDTH + 32, frameWidth - edge - 8) }),
      '--io-tip': `${(right ? frameWidth - x : x) - edge - 6}px`,
    };
    // A field that is still covered stays covered in the magnified crop, too.
    const covers = views
      .filter((v) => v.state === 'hidden')
      .flatMap((v) => v.item.maskIds.map((id) => ({ v, mask: maskOf(id) })))
      .filter(({ mask: m }) => m !== undefined && overlaps(bounds(m), box));
    return (
      <div
        className={`io-bubble${answer === '' ? ' io-bubble--crop' : ''}${right ? ' io-bubble--right' : ''}${below ? '' : ' io-bubble--above'}`}
        style={style}
        aria-hidden="true"
        data-testid="io-bubble"
        data-pan-ignore
        // A tap closes it and never reaches the field behind it.
        onClick={(e) => {
          e.stopPropagation();
          onSpotlight(null);
        }}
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
          >
            {covers.length > 0 && (
              <svg
                viewBox={`${box.x * ratio} ${box.y} ${box.w * ratio} ${box.h}`}
                preserveAspectRatio="none"
                style={{ width: width * k, height: height * k }}
              >
                {covers.map(
                  ({ v, mask: m }) =>
                    m && (
                      <g key={m.id} className={classOf(v)} style={styleOf(v)}>
                        <Shape
                          mask={m}
                          ratio={ratio}
                          className="io-shape"
                          sharp={looks.get(m.id)?.color !== undefined}
                        />
                      </g>
                    ),
                )}
              </svg>
            )}
          </span>
        )}
      </div>
    );
  };

  const largeLabel = t(
    large
      ? 'cardTypes.image-occlusion.review.closeLarge'
      : 'cardTypes.image-occlusion.review.openLarge',
  );

  const nextLabel = t('cardTypes.image-occlusion.review.next');
  const tools = (
    <div className="io-tools">
      {explore && (
        <button
          type="button"
          className={
            large ? 'ka-btn ka-btn--glass io-next' : 'ka-btn ka-btn--glass ka-btn--icon io-next'
          }
          {...(large ? {} : { 'aria-label': nextLabel, title: nextLabel })}
          disabled={next === undefined}
          onClick={openNext}
        >
          <Icon name="down" size={20} />
          {large && nextLabel}
        </button>
      )}
      <span className="io-tools__end">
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

  const stageStyle = {
    transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
    ...(size.width > 0 ? { width: size.width, height: size.height } : {}),
    '--io-unzoom': 1 / transform.scale,
  } as CSSProperties;

  return (
    <div className={large ? 'io-picture io-picture--large' : 'io-picture'}>
      {!large && (
        <div className="io-head">
          {header}
          {tools}
        </div>
      )}
      <div
        ref={frameRef}
        className="io-frame"
        style={{ '--io-ratio': ratio } as CSSProperties}
        data-ready={ready}
        {...handlers}
        onClick={onFrameClick}
        data-testid="io-frame"
      >
        <div
          className={gliding ? 'io-stage io-stage--glide' : 'io-stage'}
          style={stageStyle}
          data-testid="io-stage"
        >
          <img src={url} alt={t('cardTypes.image-occlusion.review.imageAlt')} draggable={false} />
          <svg className="io-svg" viewBox={`0 0 ${ratio} 1`} preserveAspectRatio="none">
            {views.map((v) => {
              return (
                <g
                  key={v.item.id}
                  role="button"
                  tabIndex={0}
                  data-field={v.item.id}
                  aria-label={nameOf(v)}
                  className={classOf(v)}
                  style={styleOf(v)}
                  onClick={(e) => {
                    const id = (e.target as Element).getAttribute('data-mask');
                    activate(v, id ?? v.item.maskIds[0] ?? '');
                  }}
                  onKeyDown={onKey(v)}
                >
                  {v.item.maskIds.map((id) => {
                    const mask = maskOf(id);
                    return mask ? (
                      <Shape
                        key={id}
                        mask={mask}
                        ratio={ratio}
                        className="io-shape"
                        sharp={looks.get(id)?.color !== undefined}
                      />
                    ) : null;
                  })}
                </g>
              );
            })}
            {/* Ring of the asked place, above its neighbours. */}
            <g aria-hidden="true">
              {views
                .filter((v) => v.target && v.state === 'hidden')
                .flatMap((v) => v.item.maskIds)
                .map((id) => {
                  const mask = maskOf(id);
                  return mask ? (
                    <Shape
                      key={id}
                      mask={mask}
                      ratio={ratio}
                      className="io-ring"
                      sharp={looks.get(id)?.color !== undefined}
                    />
                  ) : null;
                })}
            </g>
            {/* The sticker that comes off: decoration above the opened field. */}
            <g aria-hidden="true">
              {views
                .filter((v) => v.state === 'open' && !v.neutral)
                .flatMap((v) => v.item.maskIds)
                .map((id) => {
                  const mask = maskOf(id);
                  return mask ? (
                    <g key={id} style={{ '--io-fill': looks.get(id)?.color } as CSSProperties}>
                      <Shape
                        mask={mask}
                        ratio={ratio}
                        className="io-peel"
                        sharp={looks.get(id)?.color !== undefined}
                      />
                    </g>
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
              // The writing in the picture is the better answer than a copy of it on top.
              const written = looks.get(id)?.writing ?? false;
              const text = v.state === 'open' ? (written ? '' : answer) : v.target ? hint : '';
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
                  {i === 0 && v.target && v.state === 'hidden' && (
                    <span className="io-badge io-badge--ask" style={box}>
                      <span>{t('cardTypes.image-occlusion.review.askMark')}</span>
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
      </div>
      {large && tools}
    </div>
  );
}
