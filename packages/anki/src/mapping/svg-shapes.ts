/**
 * Minimal SVG reader for the masks of the add-on "Image Occlusion Enhanced" (ADR 0015 section 5).
 * Workers have no `DOMParser`, so this is a small tokenizer for the subset the add-on writes:
 * elements with attributes, groups, `transform`. Nothing of the SVG is ever stored.
 */
import { IDENTITY, multiply, rotation, type Affine, type Primitive } from './io-geometry.js';

export class SvgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SvgError';
  }
}

interface SvgElement {
  name: string;
  attrs: Record<string, string>;
  children: SvgElement[];
}

/** Larger mask files are not plausible for the add-on and are refused. */
const MAX_SVG_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 32;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const ATTR_RE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Parses the element tree. Throws `SvgError` on anything not well-formed. */
export function parseSvg(text: string): SvgElement {
  if (text.length > MAX_SVG_BYTES) throw new SvgError('too large');
  // Comments, processing instructions, doctype and CDATA carry no shapes.
  const src = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/gi, '');
  const root: SvgElement = { name: '#root', attrs: {}, children: [] };
  const stack: SvgElement[] = [root];
  const tagRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let pos = 0;
  for (let m = tagRe.exec(src); m; m = tagRe.exec(src)) {
    if (src.slice(pos, m.index).includes('<')) throw new SvgError('malformed tag');
    pos = tagRe.lastIndex;
    const [, closing, rawName, rawAttrs, selfClosing] = m;
    const name = (rawName as string).replace(/^svg:/, '');
    const top = stack[stack.length - 1] as SvgElement;
    if (closing) {
      if (top.name !== name || stack.length === 1) throw new SvgError('unbalanced');
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (rawAttrs ?? '').matchAll(ATTR_RE)) {
      attrs[a[1] as string] = decodeEntities(a[2] ?? a[3] ?? '');
    }
    const el: SvgElement = { name, attrs, children: [] };
    top.children.push(el);
    if (!selfClosing) {
      if (stack.length > MAX_DEPTH) throw new SvgError('too deep');
      stack.push(el);
    }
  }
  if (src.slice(pos).includes('<')) throw new SvgError('malformed tag');
  if (stack.length !== 1) throw new SvgError('unclosed element');
  const svg = root.children.find((c) => c.name === 'svg');
  if (!svg || root.children.length !== 1) throw new SvgError('no svg root');
  return svg;
}

const num = (v: string | undefined): number => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? n : NaN;
};

/** Parses an SVG `transform` list (matrix, translate, scale, rotate, skewX, skewY). */
export function parseTransform(value: string | undefined): Affine {
  if (!value || value.trim() === '') return IDENTITY;
  let m: Affine = IDENTITY;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let rest = value;
  for (const t of value.matchAll(re)) {
    rest = rest.replace(t[0], '');
    const args = (t[2] ?? '')
      .split(/[\s,]+/)
      .filter((s) => s !== '')
      .map(Number);
    if (args.some((a) => !Number.isFinite(a))) throw new SvgError('bad transform');
    const [p0 = 0, p1, p2, p3, p4, p5] = args;
    let step: Affine;
    switch (t[1]) {
      case 'matrix':
        if (args.length !== 6) throw new SvgError('bad matrix');
        step = [p0, p1 as number, p2 as number, p3 as number, p4 as number, p5 as number];
        break;
      case 'translate':
        step = [1, 0, 0, 1, p0, p1 ?? 0];
        break;
      case 'scale':
        step = [p0, 0, 0, p1 ?? p0, 0, 0];
        break;
      case 'rotate':
        step = rotation(p0, p1 ?? 0, p2 ?? 0);
        break;
      case 'skewX':
        step = [1, 0, Math.tan((p0 * Math.PI) / 180), 1, 0, 0];
        break;
      case 'skewY':
        step = [1, Math.tan((p0 * Math.PI) / 180), 0, 1, 0, 0];
        break;
      default:
        throw new SvgError('unknown transform');
    }
    m = multiply(m, step);
  }
  if (rest.replace(/[\s,]/g, '') !== '') throw new SvgError('bad transform');
  return m;
}

function pointsOf(value: string | undefined): [number, number][] {
  const n = (value ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter((s) => s !== '')
    .map(Number);
  if (n.length % 2 !== 0 || n.some((v) => !Number.isFinite(v))) throw new SvgError('bad points');
  const out: [number, number][] = [];
  for (let i = 0; i < n.length; i += 2) out.push([n[i] as number, n[i + 1] as number]);
  return out;
}

/** One shape of a mask node in pixel coordinates of the SVG canvas. */
export interface SvgShape {
  primitive: Primitive;
  transform: Affine;
}

function primitiveOf(el: SvgElement): Primitive | null | 'unsupported' {
  const a = el.attrs;
  switch (el.name) {
    case 'rect':
      return {
        kind: 'rect',
        x: num(a.x) || 0,
        y: num(a.y) || 0,
        w: num(a.width),
        h: num(a.height),
      };
    case 'ellipse':
      return {
        kind: 'ellipse',
        cx: num(a.cx) || 0,
        cy: num(a.cy) || 0,
        rx: num(a.rx),
        ry: num(a.ry),
      };
    case 'circle':
      return {
        kind: 'ellipse',
        cx: num(a.cx) || 0,
        cy: num(a.cy) || 0,
        rx: num(a.r),
        ry: num(a.r),
      };
    case 'polygon':
    case 'polyline':
      return { kind: 'polygon', points: pointsOf(a.points) };
    case 'title':
    case 'desc':
    case 'defs':
    case 'metadata':
      return null;
    default:
      // path, line, text, image …: not a mask shape we can take over.
      return 'unsupported';
  }
}

const valid = (p: Primitive): boolean =>
  p.kind === 'polygon'
    ? p.points.length >= 3
    : p.kind === 'rect'
      ? p.w > 0 && p.h > 0
      : p.rx > 0 && p.ry > 0;

function collect(
  el: SvgElement,
  parent: Affine,
  out: SvgShape[],
  skipped: { n: number; text: number },
): void {
  const m = multiply(parent, parseTransform(el.attrs.transform));
  if (el.name === 'text') {
    // A label the add-on draws on the image, not a mask: counted apart from unknown shapes.
    skipped.text++;
    return;
  }
  if (el.name === 'g') {
    for (const c of el.children) collect(c, m, out, skipped);
    return;
  }
  const p = primitiveOf(el);
  if (p === null) return;
  if (p === 'unsupported' || !valid(p)) {
    skipped.n++;
    return;
  }
  out.push({ primitive: p, transform: m });
}

/** One mask node of the add-on: a shape or a group of shapes, answered as one field. */
export interface SvgMaskItem {
  /** `id` attribute (the add-on writes `<uuid>-<ao|oa>-<n>`), if any. */
  id: string | undefined;
  shapes: SvgShape[];
  /** Child shapes that could not be taken over (path, line …). */
  skipped: number;
  /** Text labels (no occlusion), left out. */
  textSkipped: number;
}

export interface SvgMasks {
  width: number;
  height: number;
  items: SvgMaskItem[];
}

function sizeOf(svg: SvgElement): { width: number; height: number } {
  let width = num(svg.attrs.width);
  let height = num(svg.attrs.height);
  if (!(width > 0 && height > 0)) {
    const vb = (svg.attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
    width = vb[2] ?? NaN;
    height = vb[3] ?? NaN;
  }
  return { width, height };
}

/**
 * Mask nodes of an add-on mask file. Like the add-on, the last top-level group with a `<title>`
 * is the mask layer (svg-edit layers); without such a layer the top-level elements are the nodes.
 * Width and height are the SVG's own size (NaN if it has none).
 */
export function readMaskItems(text: string): SvgMasks {
  const svg = parseSvg(text);
  const elements = svg.children;
  const last = elements[elements.length - 1];
  const layer =
    last && last.name === 'g' && last.children.some((c) => c.name === 'title') ? last : undefined;
  const base = multiply(
    parseTransform(svg.attrs.transform),
    layer ? parseTransform(layer.attrs.transform) : IDENTITY,
  );
  const nodes = (layer ? layer.children : elements).filter(
    (c) => !['title', 'desc', 'defs', 'metadata', 'style', 'image'].includes(c.name),
  );
  const items = nodes.map((node) => {
    const shapes: SvgShape[] = [];
    const skipped = { n: 0, text: 0 };
    collect(node, base, shapes, skipped);
    return { id: node.attrs.id, shapes, skipped: skipped.n, textSkipped: skipped.text };
  });
  return { ...sizeOf(svg), items };
}
