import { step } from '../a11y/keys';

/** Parts of a card that can be operated: options, text field, coverable rows, gaps, image fields. */
const PARTS =
  'input:not(:disabled), textarea, [role="button"][tabindex="0"]:not([data-glossary-entry])';

/** Moves the focus to the next part of the card; `false` when the card has none. */
export function moveInCard(card: HTMLElement, by: 1 | -1): boolean {
  // A switch between two views of the card is not a part of it.
  const parts = [...card.querySelectorAll<HTMLElement>(PARTS)].filter(
    (part) => !part.closest('.ka-segments'),
  );
  const active = document.activeElement;
  // Inside a radio group the browser moves and selects by itself.
  if (active instanceof HTMLInputElement && active.type === 'radio') return false;
  const next = step(
    parts,
    parts.find((part) => part === active),
    by,
  );
  // At the end the key scrolls the page as usual.
  if (!next || next === active) return false;
  next.focus();
  if (next instanceof HTMLInputElement && next.type === 'radio') next.click();
  return true;
}

/**
 * Moves the focus between the rating buttons. The first press picks a side: left is the lowest
 * rating, right the first one that counts as known. Enter or Space then confirms.
 */
export function moveInRatings(
  dock: HTMLElement,
  buttons: readonly { grade: number }[],
  by: 1 | -1,
): void {
  const rates = [...dock.querySelectorAll<HTMLElement>('.ka-rate')];
  const current = rates.find((rate) => rate === document.activeElement);
  if (current) step(rates, current, by)?.focus();
  else rates[by === 1 ? buttons.findIndex((button) => button.grade >= 3) : 0]?.focus();
}
