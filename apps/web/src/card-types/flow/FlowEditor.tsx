import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FLOW_KINDS,
  flowLinks,
  flowLook,
  type FieldIssue,
  type FlowBox,
  type FlowFields,
  type FlowLink,
} from '@kartei/card-types';
import { newId } from '@kartei/core';
import { Icon } from '@kartei/ui';
import { COLOR_SUGGESTIONS } from '../../decks/DeckEditor';
import { Issues } from '../shared/Issues';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import './flow.css';

const base = 'cardTypes.flow';

function without<K extends keyof FlowBox>(box: FlowBox, key: K): FlowBox {
  const copy = { ...box };
  delete copy[key];
  return copy;
}

/** Colour, "shown from the start" and the ways out of one box. */
function BoxOptions({
  boxes,
  index,
  onBox,
  issues,
  onSheet,
}: {
  boxes: readonly FlowBox[];
  index: number;
  onBox: (box: FlowBox) => void;
  issues: readonly FieldIssue[];
  /** The chart has a sheet, so the box needs a place on it. */
  onSheet: boolean;
}) {
  const { t } = useTranslation();
  const box = boxes[index]!;
  const n = index + 1;
  const links = flowLinks(boxes, index);
  const others = boxes.flatMap((b, i) =>
    b.id === box.id || b.loose ? [] : [{ id: b.id, n: i + 1, text: b.text }],
  );
  const setLinks = (next: FlowLink[]) => onBox({ ...box, next });
  const patchLink = (at: number, change: Partial<FlowLink>) =>
    setLinks(links.map((l, i) => (i === at ? { ...l, ...change } : l)));
  const free = others.filter((o) => !links.some((l) => l.to === o.id));
  const unused = free.find((o) => n < o.n) ?? free[0];
  const place = box.at ?? (onSheet ? { x: 0, y: 0, w: 0, h: 0 } : undefined);
  return (
    <div className="flex flex-col gap-3">
      <select
        className="ka-input"
        aria-label={t(`${base}.kind`, { n })}
        value={box.kind ?? ''}
        onChange={(e) =>
          onBox(e.target.value === '' ? without(box, 'kind') : { ...box, kind: e.target.value })
        }
      >
        <option value="">{t(`${base}.kinds.none`)}</option>
        {FLOW_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`${base}.kinds.${k}`)}
          </option>
        ))}
      </select>
      <Issues issues={issues} path={`boxes.${index}.kind`} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={box.color !== undefined}
            onChange={(e) =>
              onBox(
                e.target.checked
                  ? { ...box, color: COLOR_SUGGESTIONS[2].hex }
                  : without(box, 'color'),
              )
            }
          />
          {t(`${base}.color`)}
        </label>
        {box.color !== undefined && (
          <input
            type="color"
            className="h-11 w-14"
            aria-label={t(`${base}.colorOf`, { n })}
            value={box.color}
            onChange={(e) => onBox({ ...box, color: e.target.value })}
          />
        )}
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={box.given === true}
            onChange={(e) =>
              onBox(e.target.checked ? { ...box, given: true } : without(box, 'given'))
            }
          />
          {t(`${base}.given`)}
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={box.loose === true}
            onChange={(e) =>
              onBox(e.target.checked ? { ...box, loose: true } : without(box, 'loose'))
            }
          />
          {t(`${base}.loose`)}
        </label>
      </div>
      <Issues issues={issues} path={`boxes.${index}.color`} />
      {links.map((link, at) => (
        <div key={at} className="flex flex-wrap items-center gap-2">
          <select
            className="ka-input min-w-0 flex-1"
            aria-label={t(`${base}.target`, { n, way: at + 1 })}
            value={link.to}
            onChange={(e) => patchLink(at, { to: e.target.value })}
          >
            {others
              .filter((o) => o.id === link.to || free.includes(o))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {t(`${base}.toBox`, { n: o.n, text: o.text.slice(0, 40) })}
                </option>
              ))}
          </select>
          <input
            className="ka-input w-28"
            aria-label={t(`${base}.wayLabel`, { n, way: at + 1 })}
            placeholder={t(`${base}.wayPlaceholder`)}
            value={link.label ?? ''}
            onChange={(e) => patchLink(at, { label: e.target.value })}
          />
          <button
            type="button"
            className="ka-row-tool"
            aria-label={t(`${base}.removeWay`, { n, way: at + 1 })}
            onClick={() => setLinks(links.filter((_, i) => i !== at))}
          >
            <Icon name="x" size={20} />
          </button>
        </div>
      ))}
      {links.length === 0 && !box.loose && (
        <p className="text-sm text-muted">{t(`${base}.ends`)}</p>
      )}
      <Issues issues={issues} path={`boxes.${index}.next`} />
      {unused && !box.loose && (
        <button
          type="button"
          className="ka-add-row"
          onClick={() => setLinks([...links, { to: unused.id }])}
        >
          <Icon name="plus" size={20} />
          {t(`${base}.addWay`, { n })}
        </button>
      )}
      {place && (
        <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <legend className="mb-1 text-sm font-medium">{t(`${base}.place`)}</legend>
          {(['x', 'y', 'w', 'h'] as const).map((side) => (
            <label key={side} className="flex flex-col gap-1 text-sm text-secondary">
              {t(`${base}.placeOf.${side}`)}
              <input
                type="number"
                className="ka-input"
                value={place[side]}
                onChange={(e) =>
                  onBox({ ...box, at: { ...place, [side]: Number(e.target.value) } })
                }
              />
            </label>
          ))}
        </fieldset>
      )}
      <Issues issues={issues} path={`boxes.${index}.at`} />
    </div>
  );
}

/** Editor of the flow chart: the boxes from top to bottom, each with its colour and its ways. */
export function FlowEditor({ fields, onChange, issues }: EditorProps<FlowFields>) {
  const { t } = useTranslation();
  function setBoxes(boxes: FlowBox[]) {
    // Ways to a box that was removed, or now stands beside the flow, go with it.
    const ids = new Set(boxes.filter((b) => !b.loose).map((b) => b.id));
    const kept = boxes.map((b) => {
      if (!b.next?.some((l) => !ids.has(l.to))) return b;
      const next = b.next.filter((l) => ids.has(l.to));
      // Without a way left the box leads to the next one again instead of ending the flow.
      return next.length > 0 ? { ...b, next } : without(b, 'next');
    });
    const { original } = fields;
    if (!original || kept.length <= fields.boxes.length)
      return onChange({ ...fields, boxes: kept });
    // The sheet grows with a box that is added below its edge.
    const reach = (from: 'x' | 'y', size: 'w' | 'h') =>
      Math.max(original[size], ...kept.map((b) => (b.at ? b.at[from] + b.at[size] : 0)));
    onChange({
      ...fields,
      boxes: kept,
      original: { ...original, w: reach('x', 'w'), h: reach('y', 'h') },
    });
  }
  /** A new box of a rebuilt original starts below all others, where it can be seen and moved. */
  const create = (): FlowBox => {
    const { original, boxes } = fields;
    const last = boxes.findLast((b) => b.at)?.at;
    if (!original || !last) return { id: newId(), text: '' };
    const y = Math.max(...boxes.map((b) => (b.at ? b.at.y + b.at.h : 0))) + last.h / 2;
    return { id: newId(), text: '', at: { ...last, y } };
  };
  return (
    <div className="ka-write-faces">
      <CardText
        label={t(`${base}.prompt`)}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
        path="prompt"
        look="question"
      />
      <p className="text-sm text-muted">{t(`${base}.editorHint`)}</p>
      {fields.original && (
        <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <legend className="mb-1 text-sm font-medium">{t(`${base}.sheet`)}</legend>
          {(['w', 'h'] as const).map((side) => (
            <label key={side} className="flex flex-col gap-1 text-sm text-secondary">
              {t(`${base}.placeOf.${side}`)}
              <input
                type="number"
                className="ka-input"
                value={fields.original![side]}
                onChange={(e) =>
                  onChange({
                    ...fields,
                    original: { ...fields.original!, [side]: Number(e.target.value) },
                  })
                }
              />
            </label>
          ))}
        </fieldset>
      )}
      <Issues issues={issues} path="original" />
      <RowList
        rows={fields.boxes}
        onRows={setBoxes}
        create={create}
        i18nBase={`${base}.boxes`}
        issues={issues}
        path="boxes"
      >
        {(box, index, patch, open) => (
          <div
            className="ka-flow-edit flex flex-col gap-2"
            style={{ '--flow-ground': flowLook(box).color } as CSSProperties}
          >
            <CardText
              label={t(`${base}.boxText`, { n: index + 1 })}
              placeholder={t(`${base}.boxPlaceholder`, { n: index + 1 })}
              value={box.text}
              onValue={(text) => patch({ text })}
              issues={issues}
              path={`boxes.${index}.text`}
            />
            {open ? (
              <BoxOptions
                boxes={fields.boxes}
                index={index}
                issues={issues}
                onSheet={fields.original !== undefined}
                onBox={(next) => setBoxes(fields.boxes.map((b, i) => (i === index ? next : b)))}
              />
            ) : (
              <>
                <Issues issues={issues} path={`boxes.${index}.color`} />
                <Issues issues={issues} path={`boxes.${index}.next`} />
                <Issues issues={issues} path={`boxes.${index}.kind`} />
                <Issues issues={issues} path={`boxes.${index}.at`} />
              </>
            )}
          </div>
        )}
      </RowList>
    </div>
  );
}
