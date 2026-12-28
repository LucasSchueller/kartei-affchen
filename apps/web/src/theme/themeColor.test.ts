import { readFileSync } from 'node:fs';
import { areas, colors } from '@kartei/ui';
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
  });

  it('follows the area', () => {
    const doc = load();
    const { light, dark } = areas.stats;
    doc.documentElement.dataset['area'] = 'stats';
    applyThemeColor(doc, 'system');
    expect(themeColors(doc)).toEqual([light['bg.top'], dark['bg.top']]);
    applyThemeColor(doc, 'dark');
    expect(themeColors(doc)).toEqual([dark['bg.top'], dark['bg.top']]);
    doc.documentElement.dataset['area'] = 'decks';
    applyThemeColor(doc, 'system');
    expect(themeColors(doc)).toEqual([LIGHT, DARK]);
  });
});
