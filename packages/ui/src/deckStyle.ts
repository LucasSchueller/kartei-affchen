import { deckColorStyle, type DeckColorStyle } from './deckColor.js';

function lightDark(light: string, dark: string): string {
  return `light-dark(${light}, ${dark})`;
}

/**
 * Inline custom properties for an element that shows a deck colour (see `.ka-deck-dot` and
 * `.ka-pill--deck`). Both themes are encoded with `light-dark()`, so the element needs no
 * knowledge of the active theme. Invalid colours yield no variables.
 */
export function deckStyleVars(hex: string): Record<string, string> {
  let light: DeckColorStyle;
  let dark: DeckColorStyle;
  try {
    light = deckColorStyle(hex, 'light');
    dark = deckColorStyle(hex, 'dark');
  } catch {
    // Deck colours are user data; an unusable value falls back to the neutral defaults in CSS.
    return {};
  }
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
