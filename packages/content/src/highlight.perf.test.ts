import { describe, expect, it } from 'vitest';
import { applyHighlight, htmlToMarkdown, stripHighlights } from './index.js';

describe('highlight scanning', () => {
  it('stays linear on hostile input', () => {
    const start = Date.now();
    stripHighlights(':rot['.repeat(50_000));
    stripHighlights('['.repeat(200_000));
    const spaces = `a${' '.repeat(100_000)}b\nc`;
    applyHighlight(spaces, 0, spaces.length, 'rot');
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('converts many coloured spans in reasonable time', () => {
    const start = Date.now();
    htmlToMarkdown('<span style="background: red">a</span> b '.repeat(10_000), {
      resolveMedia: () => null,
    });
    expect(Date.now() - start).toBeLessThan(4000);
  });
});
