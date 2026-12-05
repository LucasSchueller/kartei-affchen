import { deckColorStyle, type DeckColorStyle } from './deckColor.js';

function lightDark(light: string, dark: string): string {
  return `light-dark(${light}, ${dark})`;
}

/**
 * Inline custom properties for an element that shows a deck colour (see `.ka-deck-dot` and
 * `.ka-pill--deck`). Both themes are encoded with `light-dark()`, so the element needs no
 * knowledge of the active theme.
 */
export function deckStyleVars(hex: string): Record<string, string> {
  const light: DeckColorStyle = deckColorStyle(hex, 'light');
  const dark: DeckColorStyle = deckColorStyle(hex, 'dark');
  return {
    '--ka-deck-color': light.color,
    '--ka-deck-tint': lightDark(light.tint, dark.tint),
    '--ka-deck-ink': lightDark(light.ink, dark.ink),
    '--ka-deck-edge': lightDark(
      light.needsBorder ? light.ink : 'transparent',
      dark.needsBorder ? dark.ink : 'transparent',
    ),
  };
}
