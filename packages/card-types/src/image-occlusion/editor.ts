import { polygonBounds, type Box, type IoFields, type Mask } from './schema.js';

/** Smallest relative width/height of a rectangle or ellipse. */
export const MIN_MASK_SIZE = 0.01;

export interface IoEditorState {
  fields: IoFields;
  /** Selected mask ids. */
  selected: readonly string[];
  tool: 'select' | 'rect' | 'ellipse' | 'polygon' | 'pan';
  /** Polygon being drawn; not part of the fields until closed with >= 3 points. */
  draft: { points: Array<[number, number]> } | null;
}

export type IoEditorAction =
  | { type: 'setTool'; tool: IoEditorState['tool'] }
  | { type: 'addShape'; shape: 'rect' | 'ellipse'; box: Box }
  | { type: 'polygonPoint'; point: [number, number] }
  | { type: 'polygonClose' }
  | { type: 'polygonCancel' }
  | { type: 'select'; ids: readonly string[]; additive?: boolean }
  | { type: 'transform'; id: string; box: Box; points?: Array<[number, number]> }
  | { type: 'delete' }
  | { type: 'group' }
  | { type: 'ungroup' }
  | {
      type: 'setProps';
      id: string;
      /** An explicit `undefined` removes the property (back to the note default). */
      props: { [K in 'answer' | 'hint' | 'color' | 'opacity']?: Mask[K] | undefined };
    }
  | { type: 'setStyle'; style: { color?: string | undefined; opacity?: number | undefined } }
  | { type: 'setMode'; mode: IoFields['mode'] }
  | { type: 'setImage'; image: IoFields['image'] };

/** Fresh editor state for existing fields. */
export function initialEditorState(fields: IoFields): IoEditorState {
  return { fields, selected: [], tool: 'select', draft: null };
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** Normalises a drag box (negative size allowed), keeps it inside 0..1 and at least the minimum size. */
function clampBox(box: Box): Box {
  const x0 = Math.min(box.x, box.x + box.w);
  const y0 = Math.min(box.y, box.y + box.h);
  const w = Math.min(1, Math.max(MIN_MASK_SIZE, Math.abs(box.w)));
  const h = Math.min(1, Math.max(MIN_MASK_SIZE, Math.abs(box.h)));
  return {
    x: Math.min(1 - w, clamp01(x0)),
    y: Math.min(1 - h, clamp01(y0)),
    w,
    h,
  };
}

function clampPoints(points: readonly (readonly [number, number])[]): Array<[number, number]> {
  return points.map(([px, py]) => [clamp01(px), clamp01(py)]);
}

function withMasks(s: IoEditorState, masks: Mask[]): IoEditorState {
  return { ...s, fields: { ...s.fields, masks } };
}

function withoutGroup(mask: Mask): Mask {
  const copy: Mask = { ...mask };
  delete copy.group;
  return copy;
}

/** Selected masks plus every other member of the groups they belong to. */
function expandGroups(s: IoEditorState): Set<string> {
  const ids = new Set(s.selected);
  const groups = new Set(
    s.fields.masks.filter((m) => ids.has(m.id) && m.group).map((m) => m.group as string),
  );
  for (const m of s.fields.masks) if (m.group && groups.has(m.group)) ids.add(m.id);
  return ids;
}

/** Pure editor model. Mask and group ids come from `newId` and are never reassigned. */
export function ioEditorReducer(
  s: IoEditorState,
  a: IoEditorAction,
  newId: () => string,
): IoEditorState {
  switch (a.type) {
    case 'setTool':
      return { ...s, tool: a.tool, draft: a.tool === 'polygon' ? s.draft : null };
    case 'addShape': {
      const id = newId();
      const mask: Mask = { id, shape: a.shape, ...clampBox(a.box) };
      return { ...withMasks(s, [...s.fields.masks, mask]), selected: [id] };
    }
    case 'polygonPoint': {
      const point: [number, number] = [clamp01(a.point[0]), clamp01(a.point[1])];
      return { ...s, draft: { points: [...(s.draft?.points ?? []), point] } };
    }
    case 'polygonClose': {
      const points = s.draft?.points ?? [];
      if (points.length < 3) return { ...s, draft: null };
      const id = newId();
      const mask: Mask = { id, shape: 'polygon', ...polygonBounds(points), points };
      return { ...withMasks(s, [...s.fields.masks, mask]), selected: [id], draft: null };
    }
    case 'polygonCancel':
      return { ...s, draft: null };
    case 'select': {
      const known = new Set(s.fields.masks.map((m) => m.id));
      const ids = a.ids.filter((id) => known.has(id));
      if (!a.additive) return { ...s, selected: ids };
      const next = new Set(s.selected);
      for (const id of ids) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return { ...s, selected: [...next] };
    }
    case 'transform':
      return withMasks(
        s,
        s.fields.masks.map((m) => {
          if (m.id !== a.id) return m;
          if (m.shape !== 'polygon') return { ...m, ...clampBox(a.box) };
          const old = m.points ?? [];
          let points: Array<[number, number]>;
          if (a.points) {
            points = clampPoints(a.points);
          } else {
            // Scale the existing outline into the new box.
            const from = polygonBounds(old);
            const to = clampBox(a.box);
            points = clampPoints(
              old.map(([px, py]) => [
                to.x + (from.w > 0 ? ((px - from.x) / from.w) * to.w : 0),
                to.y + (from.h > 0 ? ((py - from.y) / from.h) * to.h : 0),
              ]),
            );
          }
          return { ...m, ...polygonBounds(points), points };
        }),
      );
    case 'delete': {
      const gone = new Set(s.selected);
      return {
        ...withMasks(
          s,
          s.fields.masks.filter((m) => !gone.has(m.id)),
        ),
        selected: [],
      };
    }
    case 'group': {
      const ids = expandGroups(s);
      if (ids.size < 2) return s;
      const group = newId();
      return withMasks(
        s,
        s.fields.masks.map((m) => (ids.has(m.id) ? { ...m, group } : m)),
      );
    }
    case 'ungroup': {
      const ids = expandGroups(s);
      return withMasks(
        s,
        s.fields.masks.map((m) => (ids.has(m.id) && m.group ? withoutGroup(m) : m)),
      );
    }
    case 'setProps':
      return withMasks(
        s,
        s.fields.masks.map((m) => {
          if (m.id !== a.id) return m;
          const next: Mask = { ...m };
          for (const key of Object.keys(a.props) as Array<keyof typeof a.props>) {
            const value = a.props[key];
            if (value === undefined) delete next[key];
            else
              Object.assign(next, { [key]: key === 'opacity' ? clamp01(value as number) : value });
          }
          return next;
        }),
      );
    case 'setStyle': {
      const style: NonNullable<IoFields['style']> = { ...s.fields.style };
      if ('color' in a.style) {
        if (a.style.color === undefined) delete style.color;
        else style.color = a.style.color;
      }
      if ('opacity' in a.style) {
        if (a.style.opacity === undefined) delete style.opacity;
        else style.opacity = clamp01(a.style.opacity);
      }
      return { ...s, fields: { ...s.fields, style } };
    }
    case 'setMode':
      return { ...s, fields: { ...s.fields, mode: a.mode } };
    case 'setImage':
      return { ...s, fields: { ...s.fields, image: a.image } };
  }
}
