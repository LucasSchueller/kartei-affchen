import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon } from './index.js';

/** Icon keys the M3 card types and editors need (plan C4). */
const M3_ICON_NAMES = [
  'fileText',
  'textCursor',
  'braces',
  'image',
  'imagePlus',
  'listChecks',
  'bookOpen',
  'camera',
  'clipboardPaste',
  'square',
  'circle',
  'pentagon',
  'pointer',
  'hand',
  'group',
  'ungroup',
  'zoomIn',
  'zoomOut',
  'maximize',
  'eye',
  'eyeOff',
  'x',
  'circleCheck',
  'circleX',
  'info',
  'more',
  'alert',
] as const;

describe('Icon', () => {
  it('renders every icon as a decorative stroke svg', () => {
    for (const name of ICON_NAMES) {
      const html = renderToStaticMarkup(createElement(Icon, { name }));
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toMatch(/<(path|line|polyline|rect|circle)\b/);
    }
  });

  it.each(M3_ICON_NAMES)('offers the M3 icon "%s"', (name) => {
    expect(ICON_NAMES).toContain(name);
    const html = renderToStaticMarkup(createElement(Icon, { name }));
    expect(html).toMatch(/<svg\b/);
  });

  it('keeps close and x as two names for the same glyph', () => {
    const close = renderToStaticMarkup(createElement(Icon, { name: 'close' }));
    const x = renderToStaticMarkup(createElement(Icon, { name: 'x' }));
    expect(x).toBe(close);
  });
});
