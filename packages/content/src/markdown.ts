import type { Nodes as HastNodes } from 'hast';
import type { Nodes, Parent, PhrasingContent, RootContent } from 'mdast';
import rehypeSanitize, { type Options, defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { isHighlightColor, HIGHLIGHT_COLORS } from './highlight.js';
import { type ClozeActive, type ClozeItem, MARKER_RE, markClozes, stripReserved } from './cloze.js';

/** Options for {@link renderMarkdown}. */
export interface RenderOptions {
  /** Maps a media id (from `media:<id>`) to a URL; `undefined` means unknown. */
  resolveMedia?: (id: string) => string | undefined;
  /**
   * Renders `{{cN::answer::hint}}`. Active clozes are hidden (`[hint]` or `[…]`)
   * or, with `reveal`, highlighted; inactive ones render as plain text.
   * Without this option cloze syntax stays literal.
   * `revealed` opens single clozes while the rest stays hidden: indexes of the active
   * clozes in document order (the `data-cloze-index` of the hidden spans).
   */
  cloze?: { active: ClozeActive; reveal: boolean; revealed?: readonly number[] };
  /**
   * Resolves the short name of an inline citation `[SHORT 12]`; `undefined` keeps the text literal.
   * With a web address in `url` the citation becomes a link that opens in a new tab.
   */
  resolveSource?: (short: string) => { label: string; title?: string; url?: string } | undefined;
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
  info: WeakMap<object, Info>;
  titles: Map<string, string>;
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
      if (found.title) {
        // The title is attached after sanitizing, so `title` is never allowed on user spans.
        const token = `${st.nonce}-t${st.titles.size}`;
        st.titles.set(token, found.title);
        props.dataBeleg = token;
      }
      // The app checks the address in full; here only web addresses pass at all.
      const href = /^https?:\/\//i.test(found.url ?? '') ? found.url : undefined;
      if (href !== undefined) props.href = href;
      out.push({
        type: 'emphasis',
        data: { hName: href === undefined ? 'span' : 'a', hProperties: props },
        children: [{ type: 'text', value: `${found.label} ${m[2] ?? ''}` }],
      });
      last = m.index + m[0].length;
    }
    if (last === 0) out.push(child);
    else if (last < child.value.length) out.push({ type: 'text', value: child.value.slice(last) });
  }
  return out;
}

// `[[g:term]]`, `[[g:term|text]]`, `[[n:<id>|text]]` (ADR 0019, sections 2 and 3). The reserved
// private-use range (cloze markers) is excluded so a reference never swallows a cloze.
const REF_RE = /\[\[([gn]):([^\][|\uE000-\uE0FF]{1,200}?)(?:\|([^\][\uE000-\uE0FF]{1,300}))?\]\]/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Splits text nodes into text and glossary / note reference nodes. Unknown shapes stay literal. */
function references(nodes: RootContent[]): RootContent[] {
  if (!nodes.some((n) => n.type === 'text' && n.value.includes('[['))) return nodes;
  // `[[g:Begriff` is parsed as text + text directive (already turned back into text); rejoin.
  const children: RootContent[] = [];
  for (const n of nodes) {
    const prev = children.at(-1);
    if (n.type === 'text' && prev?.type === 'text') prev.value += n.value;
    else children.push(n.type === 'text' ? { ...n } : n);
  }
  const out: RootContent[] = [];
  for (const child of children) {
    if (child.type !== 'text' || !child.value.includes('[[')) {
      out.push(child);
      continue;
    }
    let last = 0;
    for (const m of child.value.matchAll(REF_RE)) {
      const ref = (m[2] ?? '').trim();
      const label = (m[3] ?? (m[1] === 'g' ? ref : '')).trim();
      // A note reference needs an id and a text; a glossary reference needs a non-empty target.
      if (ref === '' || (m[1] === 'n' && (!UUID_RE.test(ref) || label === ''))) continue;
      if (m.index > last) out.push({ type: 'text', value: child.value.slice(last, m.index) });
      const note = m[1] === 'n';
      out.push({
        type: 'emphasis',
        data: {
          hName: note ? 'a' : 'span',
          hProperties: note
            ? { className: ['ka-note-ref'], dataNoteRef: ref.toLowerCase() }
            : { className: ['ka-glossary'], dataGlossaryRef: ref },
        },
        children: [{ type: 'text', value: label === '' ? ref : label }],
      });
      last = m.index + m[0].length;
    }
    if (last === 0) out.push(child);
    else if (last < child.value.length) out.push({ type: 'text', value: child.value.slice(last) });
  }
  return out;
}

interface Info {
  starts: readonly number[];
  ends: readonly number[];
}

const NO_INFO: Info = { starts: [], ends: [] };

/** Unresolved cloze markers inside a node (cached for processed parents). */
function infoOf(node: RootContent, st: State): Info {
  const cached = st.info.get(node);
  if (cached) return cached;
  if (node.type !== 'text' || !/[-]/.test(node.value)) return NO_INFO;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const m of node.value.matchAll(MARKER_RE)) {
    (m[1] === '' ? starts : ends).push(Number(m[2]));
  }
  return { starts, ends };
}

interface Piece {
  node?: RootContent;
  marker?: 'start' | 'end';
  idx: number;
  info: Info;
  dead: boolean;
  repl?: RootContent[];
}

function splitMarkers(children: RootContent[], st: State): Piece[] {
  const out: Piece[] = [];
  const node = (n: RootContent): void => {
    out.push({ node: n, idx: -1, info: infoOf(n, st), dead: false });
  };
  for (const child of children) {
    if (child.type !== 'text' || !/[-]/.test(child.value)) {
      node(child);
      continue;
    }
    let last = 0;
    for (const m of child.value.matchAll(MARKER_RE)) {
      if (m.index > last) node({ type: 'text', value: child.value.slice(last, m.index) });
      const idx = Number(m[2]);
      const start = m[1] === '';
      out.push({
        marker: start ? 'start' : 'end',
        idx,
        info: start ? { starts: [idx], ends: [] } : { starts: [], ends: [idx] },
        dead: false,
      });
      last = m.index + m[0].length;
    }
    if (last < child.value.length) node({ type: 'text', value: child.value.slice(last) });
  }
  return out;
}

function hiddenText(item: ClozeItem): string {
  const hint = item.hint?.trim();
  return `[${hint ? hint : '…'}]`;
}

/** True if the active cloze with this index is shown (all revealed, or opened individually). */
function isOpen(st: State, idx: number): boolean {
  const c = st.o.cloze;
  return (c?.reveal ?? false) || (c?.revealed?.includes(idx) ?? false);
}

function clozeSpan(
  st: State,
  item: ClozeItem,
  state: 'hidden' | 'revealed',
  children: PhrasingContent[],
) {
  return {
    type: 'emphasis' as const,
    data: {
      hName: 'span',
      hProperties: {
        className: ['cloze', `cloze-${state}`],
        dataCloze: String(item.num),
        // Only in individual mode, so the plain output stays unchanged.
        ...(st.o.cloze?.revealed ? { dataClozeIndex: String(st.items.indexOf(item)) } : {}),
      },
    },
    children,
  };
}

const hiddenSpan = (st: State, item: ClozeItem): RootContent =>
  clozeSpan(st, item, 'hidden', [{ type: 'text', value: hiddenText(item) }]);

/**
 * Joins start and end markers among siblings into cloze nodes. Markers that do
 * not pair up here (the cloze crosses formatting boundaries) never expose the
 * answer while hidden: the answer is removed and `[hint]` is shown instead.
 * Unresolved markers stay in the tree so an ancestor can pair them.
 */
function mergeClozes(children: RootContent[], st: State): { children: RootContent[]; info: Info } {
  const reveal = st.o.cloze?.reveal ?? false;
  const pieces = splitMarkers(children, st);
  const startAt = new Map<number, number>();
  const endAt = new Map<number, number>();
  pieces.forEach((p, k) => {
    for (const n of p.info.starts) if (!startAt.has(n)) startAt.set(n, k);
    for (const n of p.info.ends) if (!endAt.has(n)) endAt.set(n, k);
  });
  const resolved = new Set<number>();
  const kill = (from: number, to: number): void => {
    for (let k = from; k <= to && k < pieces.length; k++) (pieces[k] as Piece).dead = true;
  };

  for (const [idx, s] of startAt) {
    const sp = pieces[s] as Piece;
    const item = st.items[idx];
    if (!item) continue;
    const e = endAt.get(idx);
    const ep = e === undefined ? undefined : (pieces[e] as Piece);
    const open = isOpen(st, idx);
    if (e !== undefined && ep && e > s) {
      resolved.add(idx);
      if (sp.marker === 'start' && ep.marker === 'end') {
        if (open) {
          const inner = pieces.slice(s + 1, e).flatMap((p) => (p.node && !p.dead ? [p.node] : []));
          sp.repl = [clozeSpan(st, item, 'revealed', inner as PhrasingContent[])];
        } else {
          sp.repl = [hiddenSpan(st, item)];
        }
        kill(s + 1, e);
      } else if (!open) {
        if (sp.marker) sp.repl = [hiddenSpan(st, item)];
        kill(s + 1, e);
      }
    } else if (!open) {
      if (sp.marker) {
        sp.repl = [hiddenSpan(st, item), { type: 'text', value: `${idx}` }];
      }
      kill(s + 1, pieces.length - 1);
    }
  }

  const out: RootContent[] = [];
  for (const p of pieces) {
    if (p.dead) continue;
    if (p.repl) out.push(...p.repl);
    else if (p.node) out.push(p.node);
    else if (p.marker === 'end' && !isOpen(st, p.idx))
      out.push({ type: 'text', value: `${p.idx}` });
  }
  if (reveal) return { children: out, info: NO_INFO };
  const starts = new Set<number>();
  const ends = new Set<number>();
  for (const n of out) {
    const info = infoOf(n, st);
    for (const x of info.starts) if (!resolved.has(x)) starts.add(x);
    for (const x of info.ends) if (!resolved.has(x)) ends.add(x);
  }
  return { children: out, info: { starts: [...starts], ends: [...ends] } };
}

const PAIR_RE = /(\d+)([\s\S]*?)\1/g;

/** Cleans a string attribute (alt, title, url, ...) of markers; hidden answers never survive. */
function cleanAttr(value: string, st: State): string {
  if (!/[-]/.test(value)) return value;
  const reveal = st.o.cloze?.reveal ?? false;
  let out = value.replace(PAIR_RE, (_m, idx: string, inner: string) => {
    const item = st.items[Number(idx)];
    return !item || isOpen(st, Number(idx)) ? inner : hiddenText(item);
  });
  if (!reveal) {
    out = out.replace(/\d+[\s\S]*$/, '…').replace(/^[\s\S]*\d+/, '…');
  }
  return stripReserved(out.replace(MARKER_RE, ''));
}

const ATTR_KEYS = ['alt', 'title', 'url', 'lang', 'meta', 'label', 'identifier'] as const;

function cleanAttrs(node: RootContent, st: State): void {
  const rec = node as unknown as Record<string, unknown>;
  for (const k of ATTR_KEYS) {
    const v = rec[k];
    if (typeof v === 'string') rec[k] = cleanAttr(v, st);
  }
}

/** Removes leftover markers from all text values. */
function sweep(node: Nodes): void {
  if (node.type === 'text') node.value = stripReserved(node.value.replace(MARKER_RE, ''));
  if ('children' in node) for (const c of node.children) sweep(c);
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
    if (st.items.length > 0) cleanAttrs(child, st);
    if (child.type === 'code' || child.type === 'inlineCode') {
      return { ...child, value: restoreInCode(child.value, st) };
    }
    if (
      child.type === 'textDirective' &&
      isHighlightColor(child.name) &&
      child.children.length > 0
    ) {
      transform(child, st, inLink);
      child.data = {
        hName: 'mark',
        hProperties: { className: ['ka-mark', `ka-mark-${child.name}`] },
      };
      return child;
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
      const para: Parent = {
        type: 'paragraph',
        children: [{ type: 'text', value: sliceSource(child, source) }],
      };
      transform(para, st);
      return para as RootContent;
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
    if ('children' in child) {
      transform(child, st, inLink || child.type === 'link' || child.type === 'linkReference');
    }
    return child;
  });
  if (!inLink) parent.children = citations(references(parent.children), st);
  if (st.items.length > 0) {
    const merged = mergeClozes(parent.children, st);
    parent.children = merged.children;
    st.info.set(parent, merged.info);
  }
}

const schema: Options = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    aside: [['className', 'box', 'box-merke', 'box-cave', 'box-vertiefung']],
    // `a` keeps its default attributes; the reference attributes are the only additions.
    a: [
      ...(defaultSchema.attributes?.a ?? []).filter(
        (x) => (Array.isArray(x) ? x[0] : x) !== 'className',
      ),
      ['className', 'ka-note-ref', 'beleg'],
      ['dataBeleg', /^[a-z0-9-]{1,64}$/],
      ['dataNoteRef', UUID_RE],
    ],
    mark: [['className', 'ka-mark', ...HIGHLIGHT_COLORS.map((c) => `ka-mark-${c}`)]],
    span: [
      ['className', 'cloze', 'cloze-hidden', 'cloze-revealed', 'beleg', 'ka-glossary'],
      ['dataGlossaryRef', /^[^\uE000-\uF8FF<>"]{1,200}$/u],
      ['dataCloze', /^\d{1,3}$/],
      ['dataClozeIndex', /^\d{1,4}$/],
      ['dataBeleg', /^[a-z0-9-]{1,64}$/],
    ],
  },
  tagNames: [...(defaultSchema.tagNames ?? []), 'aside', 'mark'],
};

const isCitation = (className: unknown): boolean =>
  Array.isArray(className) && className.includes('beleg');

function restoreMedia(
  node: HastNodes,
  resolved: Map<string, string>,
  titles: Map<string, string>,
): void {
  if (node.type === 'element' && 'dataBeleg' in node.properties) {
    const token = node.properties.dataBeleg;
    const title = typeof token === 'string' ? titles.get(token) : undefined;
    delete node.properties.dataBeleg;
    if (title !== undefined) node.properties.title = title;
  }
  if (node.type === 'element' && node.tagName === 'a' && isCitation(node.properties.className)) {
    // Attached after sanitizing, so links in the text cannot carry them.
    node.properties.target = '_blank';
    node.properties.rel = ['noopener', 'noreferrer'];
  }
  if (node.type === 'element' && node.tagName === 'img') {
    const src = node.properties.src;
    if (typeof src === 'string' && resolved.has(src)) {
      node.properties.src = resolved.get(src);
    } else if (typeof src === 'string' && src.startsWith('#')) {
      delete node.properties.src;
    }
  }
  if ('children' in node) for (const c of node.children) restoreMedia(c, resolved, titles);
}

/**
 * Renders Markdown (GFM, boxes `:::merke|cave|vertiefung`, highlights `:rot[text]`, `media:<id>` images)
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
    info: new WeakMap(),
    titles: new Map(),
  };
  transform(tree, st);
  if (st.items.length > 0) sweep(tree);
  const hast = unified().use(remarkRehype).use(rehypeSanitize, schema).runSync(tree);
  restoreMedia(hast, st.resolved, st.titles);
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
