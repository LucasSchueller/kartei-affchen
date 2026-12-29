import { accentColors, type Accent, type ThemePreference } from '@kartei/ui';

/**
 * Keeps the colour of the browser bar in step with the choice under "Aussehen". `index.html` has
 * one `theme-color` per system theme; a forced theme writes its colour into both of them.
 */
export function applyThemeColor(
  doc: Document,
  preference: ThemePreference,
  accent: Accent = 'sky',
): void {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    const system = meta.getAttribute('media')?.includes('dark') ? 'dark' : 'light';
    const theme = preference === 'system' ? system : preference;
    meta.setAttribute('content', accentColors(accent, theme)['bg.top']!);
  }
}
