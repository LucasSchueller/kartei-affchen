/**
 * The small part of Anki's template language the import needs (ADR 0015 sections 2 and 4):
 * reading which fields a template shows, and rendering a template for the fallback way.
 * Supported: `{{Field}}`, filters (`{{text:Field}}`, `{{type:Field}}`, unknown filters show the
 * field), sections `{{#Field}}`/`{{^Field}}`…`{{/Field}}`, `{{FrontSide}}`, `{{Tags}}`, `{{Deck}}`.
 */

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'field'; name: string; filters: string[] }
  | { kind: 'section'; name: string; inverted: boolean; children: Node[] };

const TOKEN_RE = /\{\{([\s\S]*?)\}\}/g;
/** Special names that are not fields. */
const SPECIAL = new Set(['FrontSide', 'Tags', 'Deck', 'Subdeck', 'Card', 'CardFlag', 'Type']);

/** Parses a template; unbalanced section tags are treated leniently like Anki's own renderer. */
export function parseTemplate(src: string): Node[] {
  const root: Node[] = [];
  const stack: { name: string; children: Node[] }[] = [{ name: '', children: root }];
  const top = () => (stack[stack.length - 1] as { children: Node[] }).children;
  let last = 0;
  for (const m of src.matchAll(TOKEN_RE)) {
    if (m.index > last) top().push({ kind: 'text', text: src.slice(last, m.index) });
    last = m.index + m[0].length;
    const raw = (m[1] ?? '').trim();
    if (raw === '' || raw.startsWith('!')) continue;
    const head = raw[0];
    if (head === '#' || head === '^') {
      const section: Node = {
        kind: 'section',
        name: raw.slice(1).trim(),
        inverted: head === '^',
        children: [],
      };
      top().push(section);
      stack.push({ name: section.name, children: section.children });
    } else if (head === '/') {
      const name = raw.slice(1).trim();
      const at = stack.map((s) => s.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
    } else {
      const parts = raw.split(':');
      const name = (parts.pop() ?? '').trim();
      top().push({ kind: 'field', name, filters: parts.map((f) => f.trim()) });
    }
  }
  if (last < src.length) top().push({ kind: 'text', text: src.slice(last) });
  return root;
}

/** Which fields a template side refers to. */
export interface TemplateRefs {
  /** Fields whose content is shown (`type:` only counts if `typeShows`). */
  shown: Set<string>;
  /** Fields used as a condition of a section. */
  conditions: Set<string>;
  /** Fields of `{{cloze:…}}`, in order. */
  cloze: string[];
  /** True if the side contains `{{FrontSide}}`. */
  frontSide: boolean;
}

/**
 * Field references of one template side. On the question side `{{type:Field}}` is an input box
 * and does not show the field; on the answer side it shows the comparison with it.
 */
export function templateRefs(src: string, side: 'question' | 'answer'): TemplateRefs {
  const out: TemplateRefs = {
    shown: new Set(),
    conditions: new Set(),
    cloze: [],
    frontSide: false,
  };
  const walk = (nodes: Node[]): void => {
    for (const n of nodes) {
      if (n.kind === 'section') {
        if (!SPECIAL.has(n.name)) out.conditions.add(n.name);
        walk(n.children);
      } else if (n.kind === 'field') {
        if (n.name === 'FrontSide') out.frontSide = true;
        if (SPECIAL.has(n.name)) continue;
        if (n.filters.includes('cloze')) out.cloze.push(n.name);
        if (n.filters.includes('type') && side === 'question') continue;
        out.shown.add(n.name);
      }
    }
  };
  walk(parseTemplate(src));
  return out;
}

/** Anki treats a field as empty if it holds nothing but whitespace and empty markup. */
export function fieldIsEmpty(html: string | undefined): boolean {
  if (html === undefined) return true;
  return (
    html
      .replace(/<\/?(br|div|p|span)\b[^>]*>/gi, '')
      .replace(/&nbsp;/gi, ' ')
      .trim() === ''
  );
}

export interface RenderContext {
  fields: ReadonlyMap<string, string>;
  tags: readonly string[];
  deck: string;
  /** Rendered question, for `{{FrontSide}}` on the answer side. */
  frontSide?: string;
}

const stripHtml = (s: string): string => s.replace(/<[^<>]*>/g, '');

/** Renders a template to HTML. The result is untrusted and must go through `htmlToMarkdown`. */
export function renderTemplate(src: string, ctx: RenderContext): string {
  const value = (name: string): string => {
    switch (name) {
      case 'FrontSide':
        return ctx.frontSide ?? '';
      case 'Tags':
        return ctx.tags.join(' ');
      case 'Deck':
        return ctx.deck;
      case 'Subdeck':
        return ctx.deck.split('::').pop() ?? '';
      default:
        return ctx.fields.get(name) ?? '';
    }
  };
  const render = (nodes: Node[]): string =>
    nodes
      .map((n) => {
        if (n.kind === 'text') return n.text;
        if (n.kind === 'section') {
          const empty = fieldIsEmpty(value(n.name));
          return empty === n.inverted ? render(n.children) : '';
        }
        if (n.filters.includes('type')) return '';
        const v = value(n.name);
        return n.filters.includes('text') ? stripHtml(v) : v;
      })
      .join('');
  return render(parseTemplate(src));
}
