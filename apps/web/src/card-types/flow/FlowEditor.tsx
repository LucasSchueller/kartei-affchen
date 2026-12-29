import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  flowLinks,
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
}: {
  boxes: readonly FlowBox[];
  index: number;
  onBox: (box: FlowBox) => void;
  issues: readonly FieldIssue[];
}) {
  const { t } = useTranslation();
  const box = boxes[index]!;
  const n = index + 1;
  const links = flowLinks(boxes, index);
  const others = boxes.flatMap((b, i) =>
    b.id === box.id ? [] : [{ id: b.id, n: i + 1, text: b.text }],
  );
  const setLinks = (next: FlowLink[]) => onBox({ ...box, next });
  const patchLink = (at: number, change: Partial<FlowLink>) =>
    setLinks(links.map((l, i) => (i === at ? { ...l, ...change } : l)));
  const free = others.filter((o) => !links.some((l) => l.to === o.id));
  const unused = free.find((o) => n < o.n) ?? free[0];
  return (
    <div className="flex flex-col gap-3">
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
      {links.length === 0 && <p className="text-sm text-muted">{t(`${base}.ends`)}</p>}
      <Issues issues={issues} path={`boxes.${index}.next`} />
      {unused && (
        <button
          type="button"
          className="ka-add-row"
          onClick={() => setLinks([...links, { to: unused.id }])}
        >
          <Icon name="plus" size={20} />
          {t(`${base}.addWay`, { n })}
        </button>
      )}
    </div>
  );
}

/** Editor of the flow chart: the boxes from top to bottom, each with its colour and its ways. */
export function FlowEditor({ fields, onChange, issues }: EditorProps<FlowFields>) {
  const { t } = useTranslation();
  function setBoxes(boxes: FlowBox[]) {
    // Ways to a box that was removed go with it.
    const ids = new Set(boxes.map((b) => b.id));
    const kept = boxes.map((b) => {
      if (!b.next?.some((l) => !ids.has(l.to))) return b;
      const next = b.next.filter((l) => ids.has(l.to));
      // Without a way left the box leads to the next one again instead of ending the flow.
      return next.length > 0 ? { ...b, next } : without(b, 'next');
    });
    onChange({ ...fields, boxes: kept });
  }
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
      <RowList
        rows={fields.boxes}
        onRows={setBoxes}
        create={(): FlowBox => ({ id: newId(), text: '' })}
        i18nBase={`${base}.boxes`}
        issues={issues}
        path="boxes"
      >
        {(box, index, patch, open) => (
          <div
            className="ka-flow-edit flex flex-col gap-2"
            style={box.color ? ({ '--flow-ground': box.color } as CSSProperties) : undefined}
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
                onBox={(next) => setBoxes(fields.boxes.map((b, i) => (i === index ? next : b)))}
              />
            ) : (
              <>
                <Issues issues={issues} path={`boxes.${index}.color`} />
                <Issues issues={issues} path={`boxes.${index}.next`} />
              </>
            )}
          </div>
        )}
      </RowList>
    </div>
  );
}
