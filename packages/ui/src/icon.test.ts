import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon } from './index.js';

describe('Icon', () => {
  it('renders every icon as a decorative stroke svg', () => {
    for (const name of ICON_NAMES) {
      const html = renderToStaticMarkup(createElement(Icon, { name }));
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toMatch(/<(path|line|polyline|rect|circle)\b/);
    }
  });
});
