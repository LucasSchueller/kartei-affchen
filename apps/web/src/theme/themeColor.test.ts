import { readFileSync } from 'node:fs';
import { accents, colors } from '@kartei/ui';
import { describe, expect, it } from 'vitest';
import { applyThemeColor } from './themeColor';

const html = readFileSync('index.html', 'utf8');
const load = (): Document => new DOMParser().parseFromString(html, 'text/html');
const themeColors = (doc: Document) =>
  [...doc.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));

const LIGHT = colors.light['bg.top'];
const DARK = colors.dark['bg.top'];

describe('browser bar colour', () => {
  it('starts with the token colours of both themes', () => {
    expect(themeColors(load())).toEqual([LIGHT, DARK]);
  });

  it('follows a forced theme and returns to the system', () => {
    const doc = load();
    applyThemeColor(doc, 'dark');
    expect(themeColors(doc)).toEqual([DARK, DARK]);
    applyThemeColor(doc, 'light');
    expect(themeColors(doc)).toEqual([LIGHT, LIGHT]);
    applyThemeColor(doc, 'system');
    expect(themeColors(doc)).toEqual([LIGHT, DARK]);
    applyThemeColor(doc, 'system', 'rose');
    expect(themeColors(doc)).toEqual([accents.rose.light['bg.top'], accents.rose.dark['bg.top']]);
  });
});
