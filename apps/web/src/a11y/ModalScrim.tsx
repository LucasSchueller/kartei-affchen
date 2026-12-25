import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from './useDialogFocus';

export interface ModalScrimProps {
  /** Escape closes the dialog; missing = it can only be closed by its own buttons. */
  onClose?: () => void;
  children: ReactNode;
}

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
  // In a portal, because a parent with `backdrop-filter` would become the containing block.
  return createPortal(
    <div
      ref={focus.ref}
      className="ka-scrim"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onClose) {
          event.stopPropagation();
          onClose();
          return;
        }
        focus.onKeyDown(event);
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
