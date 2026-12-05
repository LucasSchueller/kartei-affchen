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

function transform(parent: Parent, source: string, o: RenderOptions): void {
  parent.children = parent.children.map((child): RootContent => {
    if (child.type === 'textDirective' || child.type === 'leafDirective') {
      // Not supported yet: keep the original text visible.
      return { type: 'text', value: sliceSource(child, source) };
    }
    if (child.type === 'containerDirective') {
      if (BOX_NAMES.has(child.name)) {
        transform(child, source, o);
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
      if (url === undefined) {
        return { type: 'text', value: child.alt ?? '' };
      }
      return { ...child, url };
    }
    if ('children' in child) transform(child, source, o);
    return child;
  });
}

const schema: Options = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? []), 'blob'],
  },
  attributes: {
    ...defaultSchema.attributes,
    aside: [['className', 'box', 'box-merke', 'box-cave', 'box-vertiefung']],
  },
  tagNames: [...(defaultSchema.tagNames ?? []), 'aside'],
};

/**
 * Renders Markdown (GFM, boxes `:::merke|cave|vertiefung`, `media:<id>` images)
 * to sanitized HTML. Unknown directives are kept as literal text. Media without
 * a resolvable URL is rendered as its alt text.
 */
export function renderMarkdown(source: string, o: RenderOptions = {}): string {
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(source);
  transform(tree, source, o);
  const hast = unified().use(remarkRehype).use(rehypeSanitize, schema).runSync(tree);
  return String(unified().use(rehypeStringify).stringify(hast));
}
