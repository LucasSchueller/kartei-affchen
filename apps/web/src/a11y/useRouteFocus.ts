import { useEffect, useRef } from 'react';

const STEP_MS = 50;
const MAX_TRIES = 30;

/**
 * After a page change the pressed link is gone and the focus falls back to the body: a screen
 * reader stays silent and Tab starts at the top again. Moves the focus to the heading of the new
 * page, unless something still has it (the tab bar, a field with autofocus) or it is the first page.
 */
export function useRouteFocus(path: string | undefined): void {
  const shown = useRef(path);
  useEffect(() => {
    const first = shown.current === undefined;
    if (path === undefined || shown.current === path) return;
    shown.current = path;
    if (first) return;
    // The old page can stay for the length of the transition and the new one may still be loading.
    let tries = 0;
    const timer = setInterval(() => {
      const heading = document.querySelector<HTMLElement>('main h2');
      const free = !document.activeElement || document.activeElement === document.body;
      if (free && heading) {
        if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      if ((free && heading) || ++tries >= MAX_TRIES) clearInterval(timer);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [path]);
}
