import { colors, type ThemePreference } from '@kartei/ui';

/**
 * Keeps the colour of the browser bar in step with the choice under "Aussehen". `index.html` has
 * one `theme-color` per system theme; a forced theme writes its colour into both of them.
 */
export function applyThemeColor(doc: Document, preference: ThemePreference): void {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    const system = meta.getAttribute('media')?.includes('dark') ? 'dark' : 'light';
    meta.setAttribute('content', colors[preference === 'system' ? system : preference]['bg.top']);
  }
}
