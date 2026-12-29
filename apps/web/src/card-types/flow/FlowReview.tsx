import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { layoutFlow, type FlowBox, type FlowEdge, type FlowFields } from '@kartei/card-types';
import { Icon, inkOn } from '@kartei/ui';
import { Markdown } from '../free-text/shared';
import { useInstanceKey } from '../shared/reviewHooks';
import { Tappable } from '../shared/Tappable';
import { useExploreMarks } from '../shared/useExploreMarks';
import type { ReviewProps } from '../types';
import './flow.css';
import { flowRoutes, type Rect, type Route } from './routes';

const base = 'cardTypes.flow';
const LANE_GAP = 20;
const ROW_GAP = 48;
const LANE_MIN = 132;

function colorsOf(box: FlowBox): CSSProperties {
  if (!box.color) return {};
  try {
    return { '--flow-ground': box.color, '--flow-ink': inkOn(box.color) } as CSSProperties;
  } catch {
    // Colours are user data; an unusable one leaves the neutral look.
    return {};
  }
}

interface BoxProps {
  box: FlowBox;
  n: number;
  open: boolean;
  failed: boolean;
  previous: boolean;
  numbered: boolean;
  /** Ways out and back, told in words once the box is open. */
  ways: readonly FlowEdge[];
  back: readonly FlowEdge[];
  numberOf: (id: string) => number;
  onTap: () => void;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}

function Box(props: BoxProps) {
  const { box, n, open, failed, previous, numbered, ways, back, numberOf, onTap } = props;
  const { t } = useTranslation();
  const body = (
    <>
      {numbered && (
        <span aria-hidden="true" className="ka-flow-number">
          {n}
        </span>
      )}
      <span className="sr-only">{t(`${base}.box`, { n })}</span>
      {/* The covered text keeps its room, so nothing moves when it is turned over. */}
      <div className="ka-flow-text" data-covered={!open || undefined} aria-hidden={!open}>
        <Markdown source={box.text} resolveMedia={props.resolveMedia} />
        {back.map((e) => (
          <p key={e.to} className="ka-flow-back">
            <Icon name="up" size={16} />
            {t(e.label ? `${base}.backLabel` : `${base}.back`, {
              n: numberOf(e.to),
              label: e.label,
            })}
          </p>
        ))}
      </div>
      {open &&
        ways.map((e) => (
          <span key={e.to} className="sr-only">
            {t(`${base}.way`, { n: numberOf(e.to), label: e.label })}
          </span>
        ))}
      {!open && (
        <span className="ka-flow-cover">
          <span aria-hidden="true">{'?'}</span>
          <span className="sr-only">
            {t('cardTypes.marks.hidden')}
            {previous && `, ${t('cardTypes.marks.previous')}`}
          </span>
        </span>
      )}
      {failed && (
        <span className="ka-flow-failed">
          <Icon name="x" size={16} />
          <span className="sr-only">{t('cardTypes.marks.failed')}</span>
        </span>
      )}
    </>
  );
  const shared = {
    className: 'ka-flow-box',
    style: colorsOf(box),
    'data-testid': 'flow-box',
    'data-colored': box.color ? true : undefined,
  };
  return box.given ? (
    <div {...shared} data-state="given">
      {body}
    </div>
  ) : (
    <Tappable
      {...shared}
      onTap={onTap}
      data-state={failed ? 'failed' : open ? 'open' : 'hidden'}
      data-previous={previous || undefined}
    >
      {body}
    </Tappable>
  );
}

const line = (points: Route['points']) => `M${points.map((p) => p.join(' ')).join('L')}`;
const head = ([x, y]: [number, number]) => `M${x - 5} ${y - 7}L${x} ${y - 1}L${x + 5} ${y - 7}`;

function Flow(props: ReviewProps<FlowFields>) {
  const { fields, previousFailedSubItems, resolveMedia } = props;
  const { t } = useTranslation();
  const layout = useMemo(() => layoutFlow(fields.boxes), [fields]);
  const ids = useMemo(() => fields.boxes.filter((b) => !b.given).map((b) => b.id), [fields]);
  const { state, tap } = useExploreMarks(ids, props);
  const board = useRef<HTMLDivElement>(null);
  const [routes, setRoutes] = useState<Route[]>([]);

  // Boxes are as high as their text, so the lines follow the measured places.
  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const cells = [...el.querySelectorAll<HTMLElement>('[data-cell]')];
    const measure = () => {
      const rects = new Map<string, Rect>(
        cells.map((c) => [
          c.dataset['cell'] ?? '',
          { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight },
        ]),
      );
      const gaps = { width: el.clientWidth, laneGap: LANE_GAP, rowGap: ROW_GAP };
      setRoutes(flowRoutes(layout, rects, gaps));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const cell of cells) observer.observe(cell);
    return () => observer.disconnect();
  }, [layout]);

  const numberOf = (id: string) => fields.boxes.findIndex((b) => b.id === id) + 1;
  return (
    <div className="flex flex-col gap-4" data-testid="flow-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      <p className="text-sm text-muted">{t('cardTypes.marks.hint')}</p>
      <div className="ka-flow-scroll">
        <div
          ref={board}
          className="ka-flow"
          style={{
            gridTemplateColumns: `repeat(${layout.lanes}, minmax(0, 1fr))`,
            columnGap: LANE_GAP,
            rowGap: ROW_GAP,
            minWidth: layout.lanes * LANE_MIN + (layout.lanes - 1) * LANE_GAP,
          }}
        >
          {fields.boxes.map((box, i) => {
            const cell = layout.cells[i]!;
            return (
              <div
                key={box.id}
                data-cell={box.id}
                className="ka-flow-cell"
                data-wide={cell.wide || undefined}
                style={{
                  gridRow: cell.row + 1,
                  gridColumn: cell.wide ? '1 / -1' : cell.lane + 1,
                }}
              >
                <Box
                  box={box}
                  n={i + 1}
                  open={box.given === true || state.revealed.includes(box.id)}
                  failed={state.failed.includes(box.id)}
                  previous={previousFailedSubItems.includes(box.id)}
                  numbered={layout.back.length > 0}
                  ways={layout.edges.filter((e) => e.from === box.id && e.label !== '')}
                  back={layout.back.filter((e) => e.from === box.id)}
                  numberOf={numberOf}
                  onTap={() => tap(box.id)}
                  resolveMedia={resolveMedia}
                />
              </div>
            );
          })}
          <svg className="ka-flow-lines" aria-hidden="true">
            {routes.map((r) => (
              <path key={r.key} d={line(r.points) + head(r.points.at(-1)!)} />
            ))}
          </svg>
          {routes.map(
            (r) =>
              r.label !== '' && (
                <span
                  key={r.key}
                  aria-hidden="true"
                  className="ka-flow-label"
                  style={{ left: r.labelAt[0], top: r.labelAt[1] }}
                >
                  {r.label}
                </span>
              ),
          )}
        </div>
      </div>
    </div>
  );
}

/** Review view of the flow chart: turn its boxes over one by one, tap again to mark. */
export function FlowReview(props: ReviewProps<FlowFields>) {
  return <Flow key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
