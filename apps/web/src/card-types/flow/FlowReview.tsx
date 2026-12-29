import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flowLook, flowSheet, layoutFlow, type FlowBox, type FlowFields } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { ModalScrim } from '../../a11y/ModalScrim';
import { Markdown } from '../free-text/shared';
import { Segments } from '../../settings/Segments';
import { useInstanceKey } from '../shared/reviewHooks';
import { useExploreMarks } from '../shared/useExploreMarks';
import { useSpotlight } from '../shared/useSpotlight';
import type { ReviewProps } from '../types';
import './flow.css';
import { FlowBoxFrame, groundOf, type FlowBoxState } from './FlowBoxBody';
import { FlowOriginal } from './FlowOriginal';
import { flowRoutes, type Rect, type Route } from './routes';

const base = 'cardTypes.flow';
const LANE_GAP = 20;
const ROW_GAP = 48;
const LANE_MIN = 132;

const VIEW_KEY = 'kartei.flow.view';

function storedView(): 'original' | 'readable' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'readable' ? 'readable' : 'original';
  } catch {
    // Storage may be blocked; the choice then lasts as long as the card.
    return 'original';
  }
}

function storeView(view: ReturnType<typeof storedView>): boolean {
  try {
    localStorage.setItem(VIEW_KEY, view);
    return true;
  } catch {
    return false;
  }
}

const line = (points: Route['points']) => `M${points.map((p) => p.join(' ')).join('L')}`;
const head = ([x, y]: [number, number]) => `M${x - 5} ${y - 7}L${x} ${y - 1}L${x + 5} ${y - 7}`;

interface BoardProps {
  fields: FlowFields;
  stateOf: (box: FlowBox) => FlowBoxState;
  onTap: (id: string) => void;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}

/** The readable view: the app places the boxes itself, so the text has its usual size. */
function FlowBoard({ fields, stateOf, onTap, resolveMedia }: BoardProps) {
  const { t } = useTranslation();
  const layout = useMemo(() => layoutFlow(fields.boxes), [fields]);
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

  const cells = new Map(layout.cells.map((c) => [c.id, c]));
  const numbered = layout.back.length > 0;
  const numberOf = (id: string) => fields.boxes.findIndex((b) => b.id === id) + 1;

  const view = (box: FlowBox) => {
    const state = stateOf(box);
    const n = numberOf(box.id);
    const { color } = flowLook(box);
    return (
      <FlowBoxFrame
        box={box}
        n={n}
        state={state}
        className={color === undefined ? 'ka-flow-box' : 'ka-flow-box ka-flow-box--colored'}
        style={groundOf(color)}
        onTap={() => onTap(box.id)}
        before={
          numbered &&
          !box.loose && (
            <span aria-hidden="true" className="ka-flow-number">
              {n}
            </span>
          )
        }
        text={
          <>
            <div
              className="ka-flow-text"
              data-covered={!state.open || undefined}
              aria-hidden={!state.open}
            >
              <Markdown source={box.text} resolveMedia={resolveMedia} />
              {layout.back
                .filter((e) => e.from === box.id)
                .map((e) => (
                  <p key={e.to} className="ka-flow-back">
                    <Icon name="up" size={16} />
                    {t(e.label ? `${base}.backLabel` : `${base}.back`, {
                      n: numberOf(e.to),
                      label: e.label,
                    })}
                  </p>
                ))}
            </div>
            {state.open &&
              layout.edges
                .filter((e) => e.from === box.id && e.label !== '')
                .map((e) => (
                  <span key={e.to} className="sr-only">
                    {t(`${base}.way`, { n: numberOf(e.to), label: e.label })}
                  </span>
                ))}
          </>
        }
      />
    );
  };

  const loose = fields.boxes.filter((b) => b.loose && b.text.trim() !== '');
  return (
    <div className="ka-flow-scroll">
      <div
        ref={board}
        className="ka-flow"
        style={{
          gridTemplateColumns: `repeat(${String(layout.lanes)}, minmax(0, 1fr))`,
          columnGap: LANE_GAP,
          rowGap: ROW_GAP,
          minWidth: layout.lanes * LANE_MIN + (layout.lanes - 1) * LANE_GAP,
        }}
      >
        {fields.boxes.map((box) => {
          const cell = cells.get(box.id);
          return (
            cell &&
            !box.loose && (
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
                {view(box)}
              </div>
            )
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
      {loose.length > 0 && (
        <div className="ka-flow-loose">
          {loose.map((box) => (
            <div key={box.id} className="ka-flow-cell">
              {view(box)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Flow(props: ReviewProps<FlowFields>) {
  const { fields, previousFailedSubItems, resolveMedia } = props;
  const { t } = useTranslation();
  const ids = useMemo(() => fields.boxes.filter((b) => !b.given).map((b) => b.id), [fields]);
  const { state, tap } = useExploreMarks(ids, props);
  const sheet = useMemo(() => flowSheet(fields), [fields]);
  const [view, setView] = useState(storedView);
  const [large, setLarge] = useState(false);
  const [spotlight, setSpotlight] = useSpotlight(
    (id) => fields.boxes.find((b) => b.id === id)?.text ?? '',
  );

  const choose = (next: typeof view) => {
    setView(next);
    setSpotlight(null);
    storeView(next);
  };
  const stateOf = (box: FlowBox): FlowBoxState => ({
    open: box.given === true || state.revealed.includes(box.id),
    failed: state.failed.includes(box.id),
    previous: previousFailedSubItems.includes(box.id),
  });

  const original = (full: boolean) =>
    sheet && (
      <FlowOriginal
        fields={fields}
        sheet={sheet}
        stateOf={stateOf}
        onTap={tap}
        spotlight={full === large ? spotlight : null}
        onSpotlight={setSpotlight}
        large={full}
        onLarge={setLarge}
        resolveMedia={resolveMedia}
      />
    );
  const asOriginal = sheet !== null && view === 'original';
  return (
    <div className="flex flex-col gap-4" data-testid="flow-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      <p className="text-sm text-muted">{t('cardTypes.marks.hint')}</p>
      {sheet && (
        <Segments
          label={t(`${base}.view.label`)}
          value={view}
          options={(['original', 'readable'] as const).map((v) => ({
            value: v,
            label: t(`${base}.view.${v}`),
          }))}
          onChange={(v) => choose(v === 'readable' ? v : 'original')}
        />
      )}
      {asOriginal ? (
        <>
          <div className="io-bleed" inert={large}>
            {original(false)}
          </div>
          {large && (
            <ModalScrim onClose={() => setLarge(false)}>
              <div
                role="dialog"
                aria-modal="true"
                aria-label={t(`${base}.view.original`)}
                className="io-large"
              >
                {original(true)}
              </div>
            </ModalScrim>
          )}
        </>
      ) : (
        <FlowBoard fields={fields} stateOf={stateOf} onTap={tap} resolveMedia={resolveMedia} />
      )}
    </div>
  );
}

/** Review view of the flow chart: turn its boxes over one by one, tap again to mark. */
export function FlowReview(props: ReviewProps<FlowFields>) {
  return <Flow key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
