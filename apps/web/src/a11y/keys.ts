/** Helpers shared by everything that listens for single-key shortcuts on the window. */

const TEXT_INPUT = /^(?!checkbox$|radio$|button$|submit$|reset$|range$|color$|file$)/;

/** Whether the element takes typed text, so single keys belong to it. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return TEXT_INPUT.test(target.type);
  return /^(TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
}

/** Whether Enter and Space already mean something on the element (link, button, own role). */
export function activatesItself(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest('a, button, summary, [role="button"]') !== null
  );
}

/** Whether the element is part of an open menu or the button that opened it. */
export function inOpenMenu(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('.ka-menu, [aria-expanded="true"]:has(+ .ka-menu)') !== null
  );
}

/** Next element in a list for an arrow key; without a current one the list starts at its end. */
export function step<T>(items: readonly T[], current: T | undefined, by: 1 | -1): T | undefined {
  const at = current === undefined ? -1 : items.indexOf(current);
  if (at === -1) return by === 1 ? items[0] : items[items.length - 1];
  return items[Math.min(items.length - 1, Math.max(0, at + by))];
}
