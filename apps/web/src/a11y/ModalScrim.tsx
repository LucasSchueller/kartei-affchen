import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from './useDialogFocus';

export interface ModalScrimProps {
  /** Escape closes the dialog; missing = it can only be closed by its own buttons. */
  onClose?: () => void;
  children: ReactNode;
}

/** Open scrims, the topmost last: only that one reacts to Escape and Tab. */
const open: symbol[] = [];

/**
 * Puts a dialog above the page: dims the rest, keeps focus inside and stops the page from
 * scrolling. The child brings its own `role="dialog"`. A click on the scrim does nothing on
 * purpose, so a half-filled form is never lost by a stray tap.
 */
export function ModalScrim({ onClose, children }: ModalScrimProps) {
  const focus = useDialogFocus();
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, []);
  // On the document: the focus drops to the body when a focused button gets disabled or the scrim
  // is clicked, and Escape and Tab have to keep working then.
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose?.();
    else focus.onKeyDown(event);
  };
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const id = Symbol('scrim');
    open.push(id);
    const listener = (event: KeyboardEvent) => {
      if (open[open.length - 1] === id) latest.current(event);
      // Single-key shortcuts of the page listen on the window; they rest while a dialog is open.
      event.stopPropagation();
    };
    document.addEventListener('keydown', listener);
    return () => {
      document.removeEventListener('keydown', listener);
      open.splice(open.indexOf(id), 1);
    };
  }, []);
  // In a portal, because a parent with `backdrop-filter` would become the containing block.
  return createPortal(
    <div ref={focus.ref} className="ka-scrim">
      {children}
    </div>,
    document.body,
  );
}
