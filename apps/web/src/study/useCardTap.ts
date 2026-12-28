import { useCallback, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { ResolvedCard } from './resolveCard';

/** Things inside a card that have their own use for a tap. */
const OPERABLE =
  'a, button, input, textarea, select, label, summary, audio, video, [role="button"], [tabindex]';

/** A popup above the card; a tap next to it only closes it. The card may itself be in a dialog. */
const popupOpen = (card: Element): boolean =>
  [...document.querySelectorAll('[role="dialog"]')].some((dialog) => !dialog.contains(card));

const hasSelection = (): boolean => window.getSelection()?.isCollapsed === false;

/**
 * Turns a card over by tapping anywhere on it. Only for cards without fields to operate
 * (`CardTypeView.tapReveals`): elsewhere a tap that just misses a field would give the answer away.
 * Keyboard and screen reader use the reveal button, so the card gets no role of its own.
 */
export function useCardTap(resolved: ResolvedCard, revealed: boolean, reveal: () => void) {
  const turns =
    resolved.kind === 'ok' &&
    (resolved.Review === undefined || (resolved.view?.tapReveals?.(resolved.ref) ?? false));
  // A card that is already open when it appears (undo) comes in like any other.
  const [cameOpen] = useState(revealed);
  // Pressing down already closes a popup or drops a selection, so the state before counts.
  const busy = useRef(false);
  const onPointerDownCapture = useCallback((e: PointerEvent<HTMLElement>) => {
    busy.current = hasSelection() || popupOpen(e.currentTarget);
  }, []);
  const onClick = (e: MouseEvent<HTMLElement>): void => {
    const { target, currentTarget } = e;
    // Clicks in a dialog bubble through the React tree without being inside the card.
    if (!(target instanceof Element) || !currentTarget.contains(target)) return;
    if (e.defaultPrevented || busy.current || hasSelection()) return;
    const hit = target.closest(OPERABLE);
    if (hit && hit !== currentTarget && currentTarget.contains(hit)) return;
    reveal();
  };
  const tappable = turns && !revealed;
  return {
    /** Entrance or turn of the card; the switch between the two starts the animation. */
    className: `${turns && revealed && !cameOpen ? 'ka-card-flip' : 'ka-card-in'}${tappable ? ' ka-card-tap' : ''}`,
    handlers: tappable ? { onPointerDownCapture, onClick } : {},
  };
}
