export const packageName = '@kartei/content';
export { mediaRefs, renderMarkdown, type RenderOptions } from './markdown.js';
export { clozeHints, clozeNumbers, clozeToPlain, insertCloze, type ClozeActive } from './cloze.js';
export {
  htmlToMarkdown,
  type HtmlDropped,
  type HtmlToMarkdownOptions,
  type HtmlToMarkdownResult,
} from './html.js';
export { AUTOLINK_SKIP_SELECTOR, skipsAutoLink } from './autolink.js';
export {
  adoptHighlights,
  applyHighlight,
  HIGHLIGHT_COLORS,
  stripHighlights,
  type HighlightColor,
  type TextEdit,
} from './highlight.js';
