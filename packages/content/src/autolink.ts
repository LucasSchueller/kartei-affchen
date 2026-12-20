/**
 * Where glossary auto-linking must not touch the rendered HTML (ADR 0019, section 2).
 *
 * The web app links on the rendered HTML tree, never in the stored Markdown. It walks the
 * text nodes of the rendered card face and filters them like this:
 *
 * ```ts
 * const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
 *   acceptNode: (n) =>
 *     n.parentElement?.closest(AUTOLINK_SKIP_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
 * });
 * ```
 *
 * For every accepted text node: set `node.data = normalizeText(node.data)` (offsets of
 * `findMatches` refer to NFC text), call `findMatches(text, matcher, mode, seen)` with one
 * `seen` set per card face, then split the node at the offsets and wrap each hit in
 * `<span class="ka-glossary" data-glossary-ref="<entryId>">`. Collect all nodes first and
 * edit afterwards (the walker must not run on a tree that changes). Clozes are skipped so
 * no answer is revealed; hidden clozes render as `[…]` and revealed ones keep `.cloze`.
 */
export const AUTOLINK_SKIP_SELECTOR = [
  'code',
  'pre',
  'kbd',
  'samp',
  'script',
  'style',
  'a',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  '.cloze',
  '[data-cloze]',
  '.ka-glossary',
  '[data-glossary-ref]',
  '.ka-note-ref',
  '[data-note-ref]',
].join(', ');

const SKIP_TAGS = new Set([
  'code',
  'pre',
  'kbd',
  'samp',
  'script',
  'style',
  'a',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);
const SKIP_CLASSES = new Set(['cloze', 'ka-glossary', 'ka-note-ref']);
const SKIP_ATTRS = new Set(['data-cloze', 'data-glossary-ref', 'data-note-ref']);

/**
 * DOM-free equivalent of `element.matches(AUTOLINK_SKIP_SELECTOR)` for one element.
 * Ancestors count too: call it for each ancestor (or use `closest` with the selector).
 */
export function skipsAutoLink(el: {
  tagName: string;
  classNames?: Iterable<string>;
  attributeNames?: Iterable<string>;
}): boolean {
  if (SKIP_TAGS.has(el.tagName.toLowerCase())) return true;
  for (const c of el.classNames ?? []) if (SKIP_CLASSES.has(c)) return true;
  for (const a of el.attributeNames ?? []) if (SKIP_ATTRS.has(a.toLowerCase())) return true;
  return false;
}
