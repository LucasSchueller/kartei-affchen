import { areas, colors, type AreaName, type ThemePreference } from '@kartei/ui';

/**
 * Keeps the colour of the browser bar in step with the choice under "Aussehen". `index.html` has
 * one `theme-color` per system theme; a forced theme writes its colour into both of them. The
 * palette is that of the area shown (`data-area`).
 */
export function applyThemeColor(doc: Document, preference: ThemePreference): void {
  const area = doc.documentElement.dataset['area'] as AreaName | undefined;
  const palette = area && area !== 'decks' ? areas[area] : colors;
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    const system = meta.getAttribute('media')?.includes('dark') ? 'dark' : 'light';
    meta.setAttribute('content', palette[preference === 'system' ? system : preference]['bg.top']);
  }
}
