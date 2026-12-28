import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motionAllowed } from '../theme/motionAllowed';

/** Matches `--ka-motion-duration-base` in `.ka-unfold`, with one frame to spare. */
const UNFOLD_MS = 240;

/**
 * Folds the options of a row open and shut. The content exists only while it can be seen, so a long
 * list stays light. On the way out it is inert at once and never swallows a tap.
 */
export function Unfold({
  open,
  onSpace,
  children,
}: {
  open: boolean;
  /** Space on a link or beside the actions, where it would only scroll the page. Buttons keep their own space. */
  onSpace?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    const moves = motionAllowed();
    const timer = setTimeout(
      () => {
        if (!open) setMounted(false);
        // Opened near the bottom, it would lie below the fold or behind the tab bar. Only its full
        // height says how far to scroll.
        // In braces: newer Chromium returns a promise here.
        else {
          ref.current?.scrollIntoView?.({ block: 'nearest', behavior: moves ? 'smooth' : 'auto' });
        }
      },
      moves ? UNFOLD_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div
      ref={ref}
      className="ka-unfold"
      data-open={open}
      // A tap beside the actions keeps the focus here, so space still folds.
      tabIndex={-1}
      inert={!open}
      aria-hidden={open ? undefined : true}
      onKeyDown={(e) => {
        if (e.key !== ' ' || !onSpace || (e.target as Element).closest('button')) return;
        e.preventDefault();
        onSpace();
      }}
    >
      <div className="ka-unfold__body">{children}</div>
    </div>
  );
}
