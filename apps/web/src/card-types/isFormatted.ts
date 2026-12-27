import { mediaRefs, renderMarkdown } from '@kartei/content';

/** Whether the rendered text looks different from what is typed: formatting, images, lists. */
export function isFormatted(source: string): boolean {
  // Without a resolver images render as nothing, so they are looked up on their own.
  if (mediaRefs(source).length > 0) return true;
  const inner = renderMarkdown(source)
    .trim()
    .replace(/^<p>|<\/p>$/g, '');
  return inner.includes('<');
}
