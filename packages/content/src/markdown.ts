import type { Nodes as HastNodes } from 'hast';
import type { Nodes, Parent, PhrasingContent, RootContent } from 'mdast';
import rehypeSanitize, { type Options, defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { type ClozeActive, type ClozeItem, MARKER_RE, markClozes, stripReserved } from './cloze.js';

/** Options for {@link renderMarkdown}. */
export interface RenderOptions {
  /** Maps a media id (from `media:<id>`) to a URL; `undefined` means unknown. */
  resolveMedia?: (id: string) => string | undefined;
  /**
   * Renders `{{cN::answer::hint}}`. Active clozes are hidden (`[hint]` or `[…]`)
   * or, with `reveal`, highlighted; inactive ones render as plain text.
   * Without this option cloze syntax stays literal.
   */
  cloze?: { active: ClozeActive; reveal: boolean };
  /** Resolves the short name of an inline citation `[SHORT 12]`; `undefined` keeps the text literal. */
  resolveSource?: (short: string) => { label: string; title?: string } | undefined;
}

const BOX_NAMES = new Set(['merke', 'cave', 'vertiefung']);
const MEDIA_PREFIX = 'media:';

function sliceSource(node: RootContent, source: string): string {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined ? '' : source.slice(start, end);
}

interface State {
  source: string;
  o: RenderOptions;
  nonce: string;
  resolved: Map<string, string>;
  items: ClozeItem[];
}

const CITATION_RE = /\[([^\s[\]\uE000-\uE0FF]+) (\d+[a-zA-Z]?(?:[-\u2013]\d+[a-zA-Z]?)?)\]/g;

/** Splits text nodes into text and citation nodes (known short names only). */
function citations(children: RootContent[], st: State): RootContent[] {
  const resolve = st.o.resolveSource;
  if (!resolve) return children;
  const out: RootContent[] = [];
  for (const child of children) {
    if (child.type !== 'text') {
      out.push(child);
      continue;
    }
    let last = 0;
    for (const m of child.value.matchAll(CITATION_RE)) {
      const found = resolve(m[1] ?? '');
      if (!found) continue;
      if (m.index > last) out.push({ type: 'text', value: child.value.slice(last, m.index) });
      const props: Record<string, string | string[]> = { className: ['beleg'] };
      if (found.title) props.title = found.title;
      out.push({
        type: 'emphasis',
        data: { hName: 'span', hProperties: props },
        children: [{ type: 'text', value: `${found.label} ${m[2] ?? ''}` }],
      });
      last = m.index + m[0].length;
    }
    if (last === 0) out.push(child);
    else if (last < child.value.length) out.push({ type: 'text', value: child.value.slice(last) });
  }
  return out;
}

type Piece = RootContent | { marker: 'start' | 'end'; idx: number };

function splitMarkers(children: RootContent[]): Piece[] {
  const out: Piece[] = [];
  for (const child of children) {
    if (child.type !== 'text' || !/[\uE000-\uE0FF]/.test(child.value)) {
      out.push(child);
      continue;
    }
    let last = 0;
    for (const m of child.value.matchAll(MARKER_RE)) {
      if (m.index > last) out.push({ type: 'text', value: child.value.slice(last, m.index) });
      out.push({ marker: m[1] === '\uE000' ? 'start' : 'end', idx: Number(m[2]) });
      last = m.index + m[0].length;
    }
    if (last < child.value.length) out.push({ type: 'text', value: child.value.slice(last) });
  }
  return out;
}

/** Joins start and end markers among siblings into cloze nodes; unmatched markers vanish. */
function mergeClozes(children: RootContent[], st: State): RootContent[] {
  const pieces = splitMarkers(children);
  const out: RootContent[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p) continue;
    if (!('marker' in p)) {
      out.push(p);
      continue;
    }
    if (p.marker === 'end') continue;
    const item = st.items[p.idx];
    const endAt = pieces.findIndex(
      (q, j) => j > i && 'marker' in q && q.marker === 'end' && q.idx === p.idx,
    );
    if (!item || endAt === -1) continue;
    const inner = pieces.slice(i + 1, endAt).filter((q): q is RootContent => !('marker' in q));
    const base = { className: ['cloze'], dataCloze: String(item.num) };
    if (st.o.cloze?.reveal) {
      out.push({
        type: 'emphasis',
        data: { hName: 'span', hProperties: { ...base, className: ['cloze', 'cloze-revealed'] } },
        children: inner as PhrasingContent[],
      });
    } else {
      const hint = item.hint?.trim();
      out.push({
        type: 'emphasis',
        data: { hName: 'span', hProperties: { ...base, className: ['cloze', 'cloze-hidden'] } },
        children: [{ type: 'text', value: `[${hint ? hint : '\u2026'}]` }],
      });
    }
    i = endAt;
  }
  return out;
}

/** Puts the original `{{cN::...}}` text back where markers ended up in code. */
function restoreInCode(value: string, st: State): string {
  return value.replace(MARKER_RE, (_m, kind: string, idx: string) => {
    const item = st.items[Number(idx)];
    if (!item) return '';
    return kind === '\uE000' ? item.openRaw : item.closeRaw;
  });
}

/** Accepts only http(s), blob: and relative URLs from the resolver. */
function isSafeMediaUrl(url: string): boolean {
  const m = /^\s*([a-z][a-z0-9+.-]*):/i.exec(url);
  if (!m) return !/^\s*\/\//.test(url);
  return ['http', 'https', 'blob'].includes((m[1] ?? '').toLowerCase());
}

function transform(parent: Parent, st: State, inLink = false): void {
  const { source, o } = st;
  parent.children = parent.children.map((child): RootContent => {
    if (child.type === 'code' || child.type === 'inlineCode') {
      return { ...child, value: restoreInCode(child.value, st) };
    }
    if (child.type === 'textDirective' || child.type === 'leafDirective') {
      // Not supported yet: keep the original text visible.
      return { type: 'text', value: sliceSource(child, source) };
    }
    if (child.type === 'containerDirective') {
      if (BOX_NAMES.has(child.name)) {
        transform(child, st);
        child.data = {
          ...child.data,
          hName: 'aside',
          hProperties: { className: ['box', `box-${child.name}`] },
        };
        return child;
      }
      return { type: 'paragraph', children: [{ type: 'text', value: sliceSource(child, source) }] };
    }
    if (child.type === 'image' && child.url.startsWith(MEDIA_PREFIX)) {
      const url = o.resolveMedia?.(child.url.slice(MEDIA_PREFIX.length));
      if (url === undefined || !isSafeMediaUrl(url)) {
        return { type: 'text', value: child.alt ?? '' };
      }
      // Placeholder survives sanitizing; the trusted URL is swapped in afterwards.
      const token = `#${st.nonce}-${st.resolved.size}`;
      st.resolved.set(token, url);
      return { ...child, url: token };
    }
    if ('children' in child) transform(child, st, inLink || child.type === 'link');
    return child;
  });
  if (!inLink) parent.children = citations(parent.children, st);
  if (st.items.length > 0) parent.children = mergeClozes(parent.children, st);
}

const schema: Options = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    aside: [['className', 'box', 'box-merke', 'box-cave', 'box-vertiefung']],
    span: [
      ['className', 'cloze', 'cloze-hidden', 'cloze-revealed', 'beleg'],
      ['dataCloze', /^\d{1,6}$/],
      'title',
    ],
  },
  tagNames: [...(defaultSchema.tagNames ?? []), 'aside'],
};

function restoreMedia(node: HastNodes, resolved: Map<string, string>): void {
  if (node.type === 'element' && node.tagName === 'img') {
    const src = node.properties.src;
    if (typeof src === 'string' && resolved.has(src)) {
      node.properties.src = resolved.get(src);
    } else if (typeof src === 'string' && src.startsWith('#')) {
      delete node.properties.src;
    }
  }
  if ('children' in node) for (const c of node.children) restoreMedia(c, resolved);
}

/**
 * Renders Markdown (GFM, boxes `:::merke|cave|vertiefung`, `media:<id>` images)
 * to sanitized HTML. Unknown directives are kept as literal text. Media without
 * a resolvable URL is rendered as its alt text.
 */
export function renderMarkdown(input: string, o: RenderOptions = {}): string {
  const marked = o.cloze ? markClozes(input, o.cloze.active) : undefined;
  const source = marked ? marked.text : input;
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(source);
  const st: State = {
    source,
    o,
    nonce: `kmedia${Math.random().toString(36).slice(2)}`,
    resolved: new Map(),
    items: marked?.items ?? [],
  };
  transform(tree, st);
  const hast = unified().use(remarkRehype).use(rehypeSanitize, schema).runSync(tree);
  restoreMedia(hast, st.resolved);
  const html = String(unified().use(rehypeStringify).stringify(hast));
  // Markers that ended up in places we do not merge (URLs, attributes) must not leak.
  return o.cloze ? stripReserved(html) : html;
}

/** Ids of all `![](media:<id>)` images in the Markdown, unique, in order of appearance. */
export function mediaRefs(source: string): string[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source);
  const ids = new Set<string>();
  const walk = (node: Nodes): void => {
    if (node.type === 'image' && node.url.startsWith(MEDIA_PREFIX)) {
      const id = node.url.slice(MEDIA_PREFIX.length);
      if (id) ids.add(id);
    }
    if ('children' in node) for (const c of node.children) walk(c);
  };
  walk(tree);
  return [...ids];
}
