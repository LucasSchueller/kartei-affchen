import type { Element, ElementContent, Nodes, Root, RootContent } from 'hast';
import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import remarkGfm from 'remark-gfm';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { stripReserved } from './cloze.js';
import { nearestHighlight, type HighlightColor } from './highlight.js';

/** Options for {@link htmlToMarkdown}. */
export interface HtmlToMarkdownOptions {
  /** Maps an `<img src>` / `[sound:]` file name to a media id; `null` = missing. */
  resolveMedia(name: string): string | null;
}

/** Counters for the import report, never content. */
export interface HtmlDropped {
  color: number;
  font: number;
  underline: number;
  script: number;
  unknownTag: number;
  svg: number;
}

export interface HtmlToMarkdownResult {
  markdown: string;
  dropped: HtmlDropped;
  /** Names that `resolveMedia` could not resolve (each name once). */
  missingMedia: string[];
}

// Private-use placeholders outside the range `stripReserved` owns (U+E000..U+E0FF).
const OPEN = '';
const CLOSE = '';
const MATH_A = '';
const MATH_B = '';
// Highlights: `:` + MARK_A + colour + MARK_B … MARK_C + `]`. The real punctuation is part of the
// placeholder so the printer sees it when it decides about `**` next to letters.
const MARK_A = '\uE106';
const MARK_B = '\uE107';
const MARK_C = '\uE108';
const BRACKET = '\uE109';
const MARK_END = `${MARK_C}]`;
const OWN_RE = /[-\uE106-\uE109]/g;
const MARK_OPEN_RE = new RegExp(`^:${MARK_A}([a-z]+)${MARK_B}$`);
const CLOZE_OPEN_RE = /^\{\{c(\d+)::/;

const KEEP = new Set([
  'p', 'div', 'br', 'hr', 'b', 'strong', 'i', 'em', 's', 'del', 'strike', 'code', 'pre',
  'blockquote', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'img', 'sub', 'sup',
]); // prettier-ignore
// Removed with their content: anything that can run code, load resources or hold form state.
const DROP_ALL = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select',
  'textarea', 'noscript', 'template', 'head', 'title', 'meta', 'link', 'base', 'audio',
  'video', 'canvas', 'applet', 'frame', 'frameset', 'math', 'svg', 'option', 'datalist',
  'dialog', 'map',
]); // prettier-ignore
const SCRIPTY = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
]);
const TABLE_PARTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);
const INLINE_FORMAT = new Set(['b', 'strong', 'i', 'em', 's', 'del', 'strike']);
const BLOCK = new Set([
  'p', 'div', 'hr', 'pre', 'blockquote', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'th', 'td', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]); // prettier-ignore
/** Nesting beyond this is flattened to text (keeps recursion in the converter bounded). */
const MAX_DEPTH = 100;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const SUB: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
}; // prettier-ignore
const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
}; // prettier-ignore
const SOUND_RE = /\[sound:([^\]]{0,300})\]/g;
const MATH_RE = /\\\(([\s\S]{0,4000}?)\\\)|\\\[([\s\S]{0,4000}?)\\\]/g;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const TAG_RE = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/gi;

/** Escapes Markdown syntax and flattens lines so math cannot form images, links, boxes or blocks. */
function escapeMath(s: string): string {
  return s.replace(/\s*\n\s*/g, ' ').replace(/[\\[\]!:`*_~|<>#&]/g, '\\$&');
}

function decodeBasic(s: string): string {
  return s.replace(/&(lt|gt|amp|nbsp|quot|apos|#39|#160);/gi, (_, e: string) => {
    switch (e.toLowerCase()) {
      case 'lt': return '<';
      case 'gt': return '>';
      case 'amp': return '&';
      case 'quot': return '"';
      case 'nbsp': case '#160': return ' ';
      default: return "'";
    }
  }); // prettier-ignore
}

/**
 * Swaps MathJax spans for placeholders (kept literal) and the delimiters of clozes for
 * placeholders (their content stays normal HTML, so formatting inside a cloze survives).
 */
function protect(html: string): { html: string; math: string[] } {
  const math: string[] = [];
  const withMath = html.replace(MATH_RE, (_m, a: string | undefined, b: string | undefined) => {
    // Only real tags go (`<y, z>` is text); the source is then escaped so it stays text in Markdown.
    const inner = escapeMath(
      decodeBasic((a ?? b ?? '').replace(/<br\s*\/?>/gi, ' ').replace(TAG_RE, '')),
    );
    math.push(a !== undefined ? `\\(${inner}\\)` : `\\[${inner}\\]`);
    return `${MATH_A}${math.length - 1}${MATH_B}`;
  });
  let out = '';
  let depth = 0;
  for (let i = 0; i < withMath.length;) {
    const ch = withMath[i];
    const open = ch === '{' ? CLOZE_OPEN_RE.exec(withMath.slice(i, i + 24)) : null;
    if (open) {
      out += `${OPEN}${open[1]}${OPEN}`;
      depth++;
      i += open[0].length;
    } else if (depth > 0 && ch === '}' && withMath[i + 1] === '}') {
      out += CLOSE;
      depth--;
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  return { html: out, math };
}

function restore(md: string, math: string[]): string {
  return restoreMarks(md)
    .replace(new RegExp(`${OPEN}(\\d+)${OPEN}`, 'g'), '{{c$1::')
    .replace(new RegExp(CLOSE, 'g'), '}}')
    .replace(new RegExp(`${MATH_A}(\\d+)${MATH_B}`, 'g'), (_, n: string) => math[Number(n)] ?? '');
}

/**
 * Fits highlights to clozes, on the printed text with placeholders. A hint is plain text, so it
 * carries none; a highlight that starts in an answer ends with it and goes on behind the cloze.
 */
function fitMarks(md: string): string {
  if (!md.includes(MARK_A) || !md.includes(OPEN)) return md;
  const tokens = new RegExp(
    `${OPEN}\\d+${OPEN}|${CLOSE}|:${MARK_A}[a-z]+${MARK_B}|${MARK_C}\\]|${BRACKET}|::(?!${MARK_A})`,
    'g',
  );
  /** Open highlights; `at` is the cloze depth they started in, `on` false = not written. */
  const marks: { open: string; at: number; on: boolean }[] = [];
  const hints: boolean[] = [];
  /** Depths of highlights that end inside a cloze they did not start in: they end behind it. */
  let late: number[] = [];
  let out = md.replace(tokens, (tok, offset: number) => {
    const inner = () => marks.filter((m) => m.at >= hints.length && m.on);
    if (tok.startsWith(OPEN)) {
      hints.push(false);
      return tok;
    }
    if (tok === BRACKET) return marks.some((m) => m.on) ? tok : ']';
    if (tok === CLOSE) {
      const cut = inner();
      hints.pop();
      const ended = MARK_END.repeat(late.filter((at) => at >= hints.length).length);
      late = late.filter((at) => at < hints.length);
      for (const m of marks) m.at = Math.min(m.at, hints.length);
      // Highlights that were only opened in a hint start behind the cloze.
      const later = marks.filter((m) => !m.on && !hints.includes(true));
      for (const m of later) m.on = true;
      const reopen = marks.filter((m) => cut.includes(m) || later.includes(m));
      return MARK_END.repeat(cut.length) + tok + ended + reopen.map((m) => m.open).join('');
    }
    if (tok === '::') {
      if (hints.length === 0 || hints.at(-1)) return tok;
      const cut = inner();
      hints[hints.length - 1] = true;
      for (const m of cut) m.on = false;
      return MARK_END.repeat(cut.length) + tok;
    }
    if (tok === MARK_END) {
      const mark = marks.pop();
      if (!mark?.on) return '';
      const end = md.indexOf(CLOSE, offset);
      // Not across lines: the highlight was closed because its block ends.
      if (mark.at < hints.length && end >= 0 && !/(?<!\\)\n/.test(md.slice(offset, end))) {
        late.push(mark.at);
        return '';
      }
      return tok;
    }
    const on = !hints.includes(true);
    marks.push({ open: tok, at: hints.length, on });
    return on ? tok : '';
  });
  // Pairs left empty, from the inside out.
  const empty = new RegExp(`:${MARK_A}[a-z]+${MARK_B}${MARK_C}\\]`, 'g');
  for (let before = ''; before !== out;) {
    before = out;
    out = out.replace(empty, '');
  }
  return out;
}

function restoreMarks(md: string): string {
  return (
    md
      // A colon directly before would make `::rot[`, which is a cloze hint or a block directive.
      .replace(new RegExp(`\\\\?:(?=:${MARK_A})`, 'g'), '&#58;')
      // `{…}` directly behind would be read as attributes. Clozes are placeholders here.
      .replace(new RegExp(`(${MARK_C}\\])\\{`, 'g'), '$1\\{')
      .replace(new RegExp(`${MARK_A}([a-z]+)${MARK_B}`, 'g'), '$1[')
      .replace(new RegExp(MARK_C, 'g'), '')
      .replace(new RegExp(BRACKET, 'g'), '\\]')
  );
}

function safeDecode(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name; // malformed escape: the raw name is the best guess
  }
}

function textOf(n: Nodes): string {
  // Iterative: input depth is attacker-controlled.
  let out = '';
  const stack: Nodes[] = [n];
  while (stack.length > 0) {
    const cur = stack.pop() as Nodes;
    if (cur.type === 'text') out += cur.value;
    else if ('children' in cur)
      for (let i = cur.children.length - 1; i >= 0; i--) stack.push(cur.children[i] as Nodes);
  }
  return out;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : Array.isArray(v) ? v.join(' ') : '';
}

/** Moves an inline format inside block children (`<b><div>a</div></b>`), keeping block borders. */
function wrapInline(tag: string, nodes: ElementContent[]): ElementContent[] {
  const out: ElementContent[] = [];
  let run: ElementContent[] = [];
  const flush = (): void => {
    if (run.some((n) => n.type !== 'text' || n.value.trim() !== '')) out.push(el(tag, {}, run));
    else out.push(...run);
    run = [];
  };
  for (const n of nodes) {
    if (n.type === 'element' && BLOCK.has(n.tagName)) {
      flush();
      out.push({ ...n, children: wrapInline(tag, n.children) });
    } else run.push(n);
  }
  flush();
  return out;
}

const markOpen = (color: HighlightColor): ElementContent => text(`:${MARK_A}${color}${MARK_B}`);
const openColor = (n: ElementContent | undefined): string | undefined =>
  n?.type === 'text' ? MARK_OPEN_RE.exec(n.value)?.[1] : undefined;
const isMarkEnd = (n: ElementContent | undefined): boolean =>
  n?.type === 'text' && n.value === MARK_END;

/** Brackets in marked text must not end the highlight. Code stays as it is. */
function guardBrackets(nodes: ElementContent[]): ElementContent[] {
  return nodes.map((n) => {
    if (n.type === 'text')
      return isMarkEnd(n) ? n : { ...n, value: n.value.replace(/\]/g, BRACKET) };
    if (n.type !== 'element' || n.tagName === 'code') return n;
    return { ...n, children: guardBrackets(n.children) };
  });
}

/** Code cannot be escaped, so a bracket in it would end the highlight. */
function hasBracketCode(n: ElementContent): boolean {
  if (n.type !== 'element') return false;
  return n.tagName === 'code' ? /[[\]]/.test(textOf(n)) : n.children.some(hasBracketCode);
}

/** Marks inline runs; blocks are entered, so a highlight never crosses a block border. */
function wrapMark(color: HighlightColor, nodes: ElementContent[]): ElementContent[] {
  const out: ElementContent[] = [];
  let run: ElementContent[] = [];
  const blank = (n: ElementContent | undefined): boolean =>
    n !== undefined &&
    ((n.type === 'text' && n.value.trim() === '') || (n.type === 'element' && n.tagName === 'br'));
  const flush = (): void => {
    let a = 0;
    let b = run.length;
    while (a < b && blank(run[a])) a++;
    while (b > a && blank(run[b - 1])) b--;
    const body = run.slice(a, b);
    out.push(...run.slice(0, a));
    if (body.some((n) => textOf(n).trim() !== '') && !body.some(hasBracketCode)) {
      // Spaces at the border stay outside.
      const first = body[0];
      const lead =
        first?.type === 'text'
          ? first.value.slice(0, first.value.length - first.value.trimStart().length)
          : '';
      if (first?.type === 'text' && lead) body[0] = text(first.value.slice(lead.length));
      const last = body.at(-1);
      const trail = last?.type === 'text' ? last.value.slice(last.value.trimEnd().length) : '';
      if (last?.type === 'text' && trail)
        body[body.length - 1] = text(last.value.slice(0, -trail.length));
      if (lead) out.push(text(lead));
      out.push(markOpen(color), ...guardBrackets(body), text(MARK_END));
      if (trail) out.push(text(trail));
    } else out.push(...body);
    out.push(...run.slice(b));
    run = [];
  };
  for (const n of nodes) {
    if (n.type === 'element' && BLOCK.has(n.tagName)) {
      flush();
      out.push(n.tagName === 'pre' ? n : { ...n, children: wrapMark(color, n.children) });
    } else run.push(n);
  }
  flush();
  return out;
}

/** Joins neighbouring text nodes; the converter is quadratic in their number otherwise. */
function joinText(parent: Root | Element): void {
  const out: ElementContent[] = [];
  let run: string[] = [];
  const flush = (): void => {
    if (run.length > 0) out.push(text(run.join('')));
    run = [];
  };
  for (const n of parent.children as ElementContent[]) {
    if (n.type === 'text') run.push(n.value);
    else {
      flush();
      if (n.type === 'element') joinText(n);
      out.push(n);
    }
  }
  flush();
  parent.children = out;
}

/** Joins highlights of one colour that touch (Anki splits them into many spans). */
function joinMarks(nodes: ElementContent[]): ElementContent[] {
  const out: ElementContent[] = [];
  const open: string[] = [];
  let closed: string | undefined;
  for (const n of nodes) {
    const color = openColor(n);
    if (color !== undefined) {
      open.push(color);
      if (closed === color) out.pop();
      else out.push(n);
      closed = undefined;
    } else {
      closed = isMarkEnd(n) ? open.pop() : undefined;
      out.push(n);
    }
  }
  return out;
}

const el = (
  tagName: string,
  properties: Element['properties'],
  children: ElementContent[],
): Element => ({
  type: 'element',
  tagName,
  properties,
  children,
});
const text = (value: string): ElementContent => ({ type: 'text', value });

/** Whitelist rebuild of the parsed tree: known tags only, attributes limited to `href`/`src`. */
function clean(root: Root, o: HtmlToMarkdownOptions): { dropped: HtmlDropped; missing: string[] } {
  const dropped: HtmlDropped = {
    color: 0,
    font: 0,
    underline: 0,
    script: 0,
    unknownTag: 0,
    svg: 0,
  };
  const missing = new Set<string>();
  const miss = (name: string): void => {
    missing.add(name.length > 200 ? `${name.slice(0, 200)}…` : name);
  };
  const resolve = (name: string): string | null => {
    if (SCHEME_RE.test(name)) return null;
    const decoded = safeDecode(name);
    return o.resolveMedia(decoded) ?? (decoded === name ? null : o.resolveMedia(name));
  };

  function sounds(value: string): ElementContent[] {
    const out: ElementContent[] = [];
    let last = 0;
    for (const m of value.matchAll(SOUND_RE)) {
      const name = (m[1] ?? '').trim();
      if (m.index > last) out.push(text(value.slice(last, m.index)));
      const id = name ? resolve(name) : null;
      if (id === null) {
        miss(name);
        out.push(text(`[Audio fehlt: ${name}]`));
      } else {
        out.push(el('a', { href: `media:${id}` }, [text(`Audio: ${name}`)]));
      }
      last = m.index + m[0].length;
    }
    if (last < value.length) out.push(text(value.slice(last)));
    return out;
  }

  function kids(nodes: RootContent[], inCell: boolean): ElementContent[] {
    return joinMarks(nodes.flatMap((n) => node(n, inCell)));
  }

  let depth = 0;
  function node(n: RootContent, inCell: boolean): ElementContent[] {
    if (n.type === 'element' && depth >= MAX_DEPTH) {
      // Absurd nesting is hostile or broken; keep the text, drop the structure.
      const t = textOf(n);
      return t ? [text(t)] : [];
    }
    depth++;
    try {
      if (n.type !== 'element') return nodeInner(n, inCell);
      const outer = marked;
      const outerCode = inCode;
      let color = highlightOf(n);
      if (color && inCode) {
        // Inside code the syntax would be shown literally.
        dropped.color++;
        color = undefined;
      }
      if (n.tagName === 'code' || n.tagName === 'pre') inCode = true;
      if (color) marked = color;
      try {
        const res = nodeInner(n, inCell);
        return color && color !== outer ? wrapMark(color, res) : res;
      } finally {
        marked = outer;
        inCode = outerCode;
      }
    } finally {
      depth--;
    }
  }

  /** Colour of the highlight around the current node. */
  let marked: HighlightColor | undefined;
  let inCode = false;
  /** Highlight colour of an element; counts colours that cannot be kept. */
  function highlightOf(n: Element): HighlightColor | undefined {
    if (DROP_ALL.has(n.tagName)) return undefined;
    const style = str(n.properties.style);
    // Black, white and grey text carries no meaning (it only keeps text readable on a colour).
    const ink = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style)?.[1] ?? str(n.properties.color);
    let lost = ink !== '' && nearestHighlight(ink) !== 'none';
    const value = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(style)?.[1];
    let color: HighlightColor | undefined;
    if (value !== undefined) {
      const near = nearestHighlight(value);
      if (near === null) lost = true;
      else if (near !== 'none') color = near;
    } else if (n.tagName === 'mark') color = 'gelb';
    if (lost) dropped.color++;
    return color;
  }

  function nodeInner(n: RootContent, inCell: boolean): ElementContent[] {
    if (n.type === 'text') {
      return sounds(n.value.replace(/ /g, ' ').replace(CONTROL_RE, ''));
    }
    if (n.type !== 'element') return []; // comments, doctype, raw
    const tag = n.tagName;
    const p = n.properties;
    if (tag === 'svg') {
      dropped.svg++;
      return [];
    }
    // Hidden in Anki (`display: none`, e.g. a field kept for scripts): hidden here, too, so a
    // template that hides the answer on the question side never reveals it.
    if (/(^|;)\s*display\s*:\s*none\b/i.test(str(p.style))) return [];
    if (DROP_ALL.has(tag)) {
      if (SCRIPTY.has(tag)) dropped.script++;
      else dropped.unknownTag++;
      return [];
    }
    if (!KEEP.has(tag)) {
      // Content stays, the tag goes.
      if (tag === 'font') {
        dropped.font++;
      } else if (tag === 'u') dropped.underline++;
      else if (tag !== 'span' && tag !== 'mark') dropped.unknownTag++;
      return kids(n.children, inCell);
    }
    switch (tag) {
      case 'br':
        return inCell ? [text(' ')] : [el('br', {}, [])];
      case 'hr':
        return [el('hr', {}, [])];
      case 'sub':
      case 'sup': {
        const t = textOf(n);
        const map = tag === 'sub' ? SUB : SUP;
        if (t !== '' && [...t].every((c) => c in map))
          return [text([...t].map((c) => map[c]).join(''))];
        return kids(n.children, inCell);
      }
      case 'img': {
        const src = str(p.src).trim();
        const id = src ? resolve(src) : null;
        if (id === null) {
          const name = src.startsWith('data:') ? 'data-URI' : src;
          miss(name);
          return [text(`[Bild fehlt: ${name.slice(0, 200)}]`)];
        }
        return [el('img', { src: `media:${id}`, alt: '' }, [])];
      }
      case 'a': {
        const href = str(p.href).replace(/[\u0000- \u007F-\u009F]/g, '');
        if (!/^(https?:|mailto:)/i.test(href)) return kids(n.children, inCell);
        return [el('a', { href }, kids(n.children, inCell))];
      }
      default: {
        const cell = inCell || tag === 'td' || tag === 'th';
        let children = kids(n.children, cell);
        if (TABLE_PARTS.has(tag)) children = children.filter((c) => c.type === 'element');
        const name = tag === 'strike' ? 'del' : tag;
        if (
          INLINE_FORMAT.has(tag) &&
          children.some((c) => c.type === 'element' && BLOCK.has(c.tagName))
        ) {
          return wrapInline(name, children);
        }
        // `**:rot[a]**` is no bold text next to a letter, `:rot[**a**]` always is.
        const [first] = children;
        if (
          INLINE_FORMAT.has(tag) &&
          openColor(first) !== undefined &&
          children.findIndex(isMarkEnd) === children.length - 1
        ) {
          return [
            first as ElementContent,
            el(name, {}, children.slice(1, -1)),
            children.at(-1) as ElementContent,
          ];
        }
        return [el(name, {}, children)];
      }
    }
  }

  root.children = kids(root.children, false);
  joinText(root);
  return { dropped, missing: [...missing] };
}

const parser = unified().use(rehypeParse, { fragment: true });
const printer = unified().use(rehypeRemark).use(remarkGfm).use(remarkStringify, {
  bullet: '-',
  emphasis: '*',
  strong: '*',
  fences: true,
  listItemIndent: 'one',
  rule: '-',
});

/**
 * Converts untrusted Anki field HTML to Markdown without a DOM (runs in Workers).
 * Cloze syntax and MathJax stay literal; nothing executable survives.
 */
export function htmlToMarkdown(html: string, o: HtmlToMarkdownOptions): HtmlToMarkdownResult {
  const { html: safeIn, math } = protect(stripReserved(html).replace(OWN_RE, ''));
  let result: ReturnType<typeof clean> = {
    dropped: { color: 0, font: 0, underline: 0, script: 0, unknownTag: 0, svg: 0 },
    missing: [],
  };
  let tree: Root;
  try {
    tree = parser.parse(safeIn);
    result = clean(tree, o);
  } catch {
    // The parser recurses per nesting level and overflows on hostile depth: keep the text only.
    const flat = decodeBasic(safeIn.replace(/<[^<>]*>/g, ' ').replace(/[ \t]{2,}/g, ' '));
    tree = { type: 'root', children: [el('p', {}, [text(flat)])] };
    result.dropped.unknownTag++;
  }
  let md = String(printer.stringify(printer.runSync(tree)));
  // Next to `**` the printer may write a character as a reference; placeholders must stay intact.
  md = md
    .replace(new RegExp(`&#x3A;(?=${MARK_A})`, 'gi'), ':')
    .replace(/&#x(E10[6-9]|F00[0-3]);/gi, (_m, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16)),
    )
    .replace(new RegExp(`(?<=${MARK_C})&#x5D;`, 'gi'), ']');
  md = fitMarks(md);
  // Anki text that happens to look like our extensions stays plain text.
  md = md.replace(/\[\[/g, '\\[\\[').replace(/:::/g, ':\\::');
  md = restore(md, math)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { markdown: md, dropped: result.dropped, missingMedia: result.missing };
}
