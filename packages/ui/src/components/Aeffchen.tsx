import { MONKEY_ART, MONKEY_VIEWBOX } from '../aeffchenArt.js';
import { outfitArt, type Outfit } from '../outfits.js';

export type AeffchenMood = keyof typeof MONKEY_ART;

export const AEFFCHEN_MOODS = Object.keys(MONKEY_ART) as readonly AeffchenMood[];

export interface AeffchenProps {
  mood: AeffchenMood;
  /** Width in px; the height follows the aspect ratio of the artwork (240:230). */
  size?: number;
  /** Accessible description (from i18n). Without a label the picture is decorative (`aria-hidden`). */
  label?: string;
  className?: string;
  /** Something to wear, earned with a level. */
  outfit?: Outfit | null;
}

/**
 * The monkey on its cloud. Flat artwork without outlines, static by default, so it is safe next to
 * a card being studied. Between cards and at the end callers may add `ka-aeffchen--jump` or
 * `ka-aeffchen--breathe`; both stop under `prefers-reduced-motion`.
 */
export function Aeffchen({ mood, size = 116, label, className, outfit }: AeffchenProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={MONKEY_VIEWBOX}
      width={size}
      height={Math.round((size * 230) / 240)}
      className={className ? `ka-aeffchen ${className}` : 'ka-aeffchen'}
      data-mood={mood}
      focusable="false"
      {...a11y}
      // Trusted static markup from aeffchenArt.ts and outfits.ts, no user input.
      dangerouslySetInnerHTML={{
        __html: outfit ? MONKEY_ART[mood] + outfitArt(outfit, mood) : MONKEY_ART[mood],
      }}
    />
  );
}
