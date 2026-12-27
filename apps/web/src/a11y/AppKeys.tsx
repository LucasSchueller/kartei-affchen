import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { activatesItself, inOpenMenu, isTyping, step } from './keys';
import { ShortcutsDialog } from './ShortcutsDialog';
import { shortcutsStore } from './shortcutsStore';

/** Second key after `G`. */
const AREAS = { s: '/decks', p: '/planung', t: '/statistik', e: '/einstellungen' } as const;
const CHORD_MS = 1500;

/** Pages where leaving can stop a running import or an exam. */
const BUSY_PAGES = /^\/(daten|probeklausur)(\/|$)/;
const FORM =
  'main :is(textarea, [role="dialog"], input:not([type]), input[type="text"], input[type="password"], input[type="email"])';

/** Single keys never leave a page that may hold something unsaved: a slip would lose it. */
function mayLeave(): boolean {
  return !BUSY_PAGES.test(window.location.pathname) && document.querySelector(FORM) === null;
}

function focusables(root: ParentNode, selector: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)];
}

/** Nothing is in use: no focus, or only the heading that got it after a page change. */
function isIdle(active: Element | null): boolean {
  return !active || active === document.body || active.matches('main h2[tabindex="-1"]');
}

/** Arrow keys inside an open `.ka-menu`, or from its button into it. */
function moveInMenu(active: Element, by: 1 | -1): void {
  const menu = active.closest('.ka-menu') ?? active.nextElementSibling;
  if (!menu) return;
  const items = focusables(menu, 'a[href], button:not([disabled])');
  step(
    items,
    items.find((item) => item === active),
    by,
  )?.focus();
}

/** Arrow keys between the entries of a list page (`data-nav-item`). */
function moveInList(active: Element | null, by: 1 | -1): boolean {
  const items = focusables(document, '[data-nav-item]');
  const row = active?.closest('li');
  const current = items.find((item) => item === active || (row && item.closest('li') === row));
  // From another control the arrows keep their usual meaning (scrolling).
  if (!current && !isIdle(active)) return false;
  const next = step(items, current, by);
  next?.focus();
  return next !== undefined;
}

/**
 * Element a page offers for a key (`data-shortcut`): the one in the focused row, otherwise the only
 * one on the page. With several rows and none focused it would be a guess, so nothing happens.
 */
function shortcutTarget(key: string): HTMLElement | undefined {
  const selector = `[data-shortcut="${key}"]`;
  const inRow = document.activeElement?.closest('li')?.querySelector<HTMLElement>(selector);
  if (inRow) return inRow;
  const all = focusables(document, selector);
  return all.length === 1 ? all[0] : undefined;
}

/**
 * Keyboard shortcuts that work on every page, and their overview (docs/design.md, "Tastatur").
 * Pages take part with attributes instead of listeners: `data-nav-item`, `data-shortcut`,
 * `data-enter` (main action when nothing is focused).
 */
export function AppKeys({ studying }: { studying: boolean }) {
  const navigate = useNavigate();
  const open = useSyncExternalStore(shortcutsStore.subscribe, shortcutsStore.get);
  const chordAt = useRef(0);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const active = document.activeElement;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const by = e.key === 'ArrowDown' ? 1 : -1;
        if (active && inOpenMenu(active)) {
          e.preventDefault();
          moveInMenu(active, by);
        } else if (moveInList(active, by)) e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (e.key === '?') {
        e.preventDefault();
        shortcutsStore.set(true);
        return;
      }
      if (e.key === 'Enter') {
        if (activatesItself(e.target)) return;
        const main = document.querySelector<HTMLElement>('[data-enter]:not(:disabled)');
        if (!main) return;
        e.preventDefault();
        main.click();
        return;
      }
      if (studying || !mayLeave()) return;
      const key = e.key.toLowerCase();
      const chord = Date.now() - chordAt.current < CHORD_MS;
      chordAt.current = 0;
      if (chord && key in AREAS) {
        e.preventDefault();
        void navigate({ to: AREAS[key as keyof typeof AREAS] });
      } else if (key === 'g') {
        chordAt.current = Date.now();
      } else if (key === '/') {
        e.preventDefault();
        void navigate({ to: '/karten' }).then(() =>
          document.querySelector<HTMLElement>('main input[type="search"]')?.focus(),
        );
      } else if (/^[a-z]$/.test(key)) {
        const target = shortcutTarget(key);
        if (!target) return;
        e.preventDefault();
        target.click();
      }
    }
    // Before React closes the menu and its focused entry is gone: focus goes back to the button.
    function onEscape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || !(e.target instanceof Element)) return;
      const button = e.target.closest('.ka-menu')?.previousElementSibling;
      if (button instanceof HTMLElement) button.focus();
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onEscape, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onEscape, true);
    };
  }, [navigate, studying]);

  return open ? <ShortcutsDialog onClose={() => shortcutsStore.set(false)} /> : null;
}
