import type { Nodes as HastNodes } from 'hast';
import type { Parent, RootContent } from 'mdast';
import rehypeSanitize, { type Options, defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

/** Options for {@link renderMarkdown}. */
export interface RenderOptions {
  /** Maps a media id (from `media:<id>`) to a URL; `undefined` means unknown. */
  resolveMedia?: (id: string) => string | undefined;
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
}

/** Accepts only http(s), blob: and relative URLs from the resolver. */
function isSafeMediaUrl(url: string): boolean {
  const m = /^\s*([a-z][a-z0-9+.-]*):/i.exec(url);
  if (!m) return !/^\s*\/\//.test(url);
  return ['http', 'https', 'blob'].includes((m[1] ?? '').toLowerCase());
}

function transform(parent: Parent, st: State): void {
  const { source, o } = st;
  parent.children = parent.children.map((child): RootContent => {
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
    if ('children' in child) transform(child, st);
    return child;
  });
}

const schema: Options = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    aside: [['className', 'box', 'box-merke', 'box-cave', 'box-vertiefung']],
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
export function renderMarkdown(source: string, o: RenderOptions = {}): string {
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(source);
  const st: State = {
    source,
    o,
    nonce: `kmedia${Math.random().toString(36).slice(2)}`,
    resolved: new Map(),
  };
  transform(tree, st);
  const hast = unified().use(remarkRehype).use(rehypeSanitize, schema).runSync(tree);
  restoreMedia(hast, st.resolved);
  return String(unified().use(rehypeStringify).stringify(hast));
}
