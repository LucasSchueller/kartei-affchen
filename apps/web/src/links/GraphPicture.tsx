import type { Hue } from '@kartei/ui';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { usePanZoom } from '../card-types/image-occlusion/usePanZoom';
import { shortLabel, type GraphView, type ViewNode } from './graphData';

const shapeClass = 'ka-graph-shape';
/** The shape says what a node is, the colour only helps to see it faster. */
const look = (hue: Hue) => ({
  fill: `var(--ka-hue-${hue}-soft)`,
  stroke: `var(--ka-hue-${hue})`,
  strokeWidth: 2,
});

/** Note: circle, deck: rounded square, tag: diamond. */
function Shape({ type }: { type: ViewNode['type'] }) {
  if (type === 'deck') {
    return (
      <rect
        className={shapeClass}
        x={-16}
        y={-16}
        width={32}
        height={32}
        rx={6}
        {...look('amber')}
      />
    );
  }
  if (type === 'tag') {
    return <path className={shapeClass} d="M0 -20 L20 0 L0 20 L-20 0 Z" {...look('pink')} />;
  }
  return <circle className={shapeClass} r={16} {...look('blue')} />;
}

/** The network as SVG, with zoom and pan. Notes can be opened by tap or keyboard. */
export function GraphPicture({
  view,
  focusKey,
  onOpen,
}: {
  view: GraphView;
  focusKey: string | undefined;
  onOpen: (noteId: string) => void;
}) {
  const { t } = useTranslation();
  const { frameRef, transform, zoomIn, zoomOut, reset, handlers } = usePanZoom();
  const { positions, width, height } = view.layout;
  const controls = [
    { key: 'zoomIn', icon: 'plus', act: zoomIn },
    { key: 'zoomOut', icon: 'minus', act: zoomOut },
    { key: 'fit', icon: 'maximize', act: reset },
  ] as const;
  const open = (node: ViewNode) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onOpen(node.ref);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end gap-2">
        {controls.map(({ key, icon, act }) => (
          <button
            key={key}
            type="button"
            onClick={act}
            aria-label={t(`links.graph.${key}`)}
            className="ka-btn ka-btn--glass ka-btn--icon"
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
      <div
        ref={frameRef}
        className="ka-card aspect-square w-full overflow-hidden sm:aspect-[4/3]"
        style={{ touchAction: transform.scale > 1 ? 'none' : 'pan-y' }}
        data-testid="link-graph"
        {...handlers}
      >
        <div
          className="h-full w-full origin-top-left"
          style={{
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          }}
        >
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-full w-full select-none"
            role="group"
            aria-label={t('links.graph.picture')}
          >
            <g aria-hidden="true">
              {view.edges.map((e) => {
                const a = positions.get(e.from);
                const b = positions.get(e.to);
                return a && b ? (
                  <line
                    key={e.id}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="var(--ka-text-muted)"
                    strokeWidth={1.5}
                  />
                ) : null;
              })}
            </g>
            {view.nodes.map((node) => {
              const p = positions.get(node.key);
              if (!p) return null;
              const isNote = node.type === 'note';
              return (
                <g
                  key={node.key}
                  transform={`translate(${p.x} ${p.y})`}
                  data-node={node.type}
                  {...(isNote
                    ? {
                        role: 'button',
                        tabIndex: 0,
                        'aria-label': t('links.openPreview', { title: node.label }),
                        'data-pan-ignore': true,
                        className: 'ka-graph-node cursor-pointer',
                        onClick: () => onOpen(node.ref),
                        onKeyDown: open(node),
                      }
                    : {})}
                >
                  {isNote && <circle r={26} fill="transparent" />}
                  <Shape type={node.type} />
                  {node.key === focusKey && (
                    <circle r={23} fill="none" stroke="var(--ka-primary)" strokeWidth={2} />
                  )}
                  <text
                    y={36}
                    textAnchor="middle"
                    fontSize={13}
                    fill="var(--ka-text)"
                    aria-hidden={isNote || undefined}
                  >
                    {shortLabel(node.label)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
