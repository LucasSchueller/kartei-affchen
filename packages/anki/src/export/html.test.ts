import { HIGHLIGHT_COLORS, htmlToMarkdown } from '@kartei/content';
import { expect, it } from 'vitest';
import { fieldHtml } from './html.js';

it('exports highlights as Anki backgrounds that come back as the same colours', () => {
  const source = HIGHLIGHT_COLORS.map((c) => `:${c}[${c}]`).join(' ');
  const html = fieldHtml(source, () => null, { imageMissing: '', audioMissing: '' });
  expect(html).not.toMatch(/ka-mark|<mark/);
  const back = htmlToMarkdown(html, { resolveMedia: () => null });
  expect(back.markdown).toBe(source);
  expect(back.dropped.color).toBe(0);
});
