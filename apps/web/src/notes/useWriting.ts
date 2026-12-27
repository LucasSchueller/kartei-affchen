import { useEffect, useState, type RefObject } from 'react';

const TEXT = '[data-write]';

/**
 * Which text of the card is being written. It stays the same while its tools are used, also when
 * a file dialog or a tool takes the focus, and ends with a tap or Tab to somewhere else.
 */
export function useWriting(dock: RefObject<HTMLElement | null>) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (active === null) return;
    const elsewhere = (target: EventTarget | null) =>
      target instanceof Element &&
      // A tool that closes itself is already gone when its click arrives here.
      target.isConnected &&
      !target.closest(TEXT) &&
      !dock.current?.contains(target) &&
      !document.activeElement?.closest(TEXT);
    // After the click, not before: the card changes its height when writing ends, and the button
    // that was meant would move away below the finger.
    const onClick = (e: MouseEvent) => {
      if (elsewhere(e.target)) setActive(null);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && elsewhere(e.target)) setActive(null);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keyup', onKeyUp);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keyup', onKeyUp);
    };
  }, [active, dock]);
  return { active, setActive };
}

/** Keeps an element at the bottom of the screen above the on-screen keyboard. */
export function useAboveKeyboard(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const place = () => {
      // A pinch zoom also shrinks the visible part, but it is no keyboard.
      const hidden =
        view.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - view.height - view.offsetTop);
      ref.current?.style.setProperty('--ka-keyboard', `${Math.round(hidden)}px`);
    };
    place();
    view.addEventListener('resize', place);
    view.addEventListener('scroll', place);
    return () => {
      view.removeEventListener('resize', place);
      view.removeEventListener('scroll', place);
    };
  }, [ref]);
}
