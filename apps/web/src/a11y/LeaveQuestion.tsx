import { useEffect, useRef, type ReactNode } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { DiscardQuestion } from './DiscardQuestion';

/**
 * Asks before unsaved input is lost, on every way out of the page: links, the back button and the
 * back swipe of a phone. `children` is what shows while nobody is leaving.
 */
export function LeaveQuestion({
  hasUnsaved,
  onStay,
  children = null,
}: {
  hasUnsaved: () => boolean;
  onStay?: () => void;
  children?: ReactNode;
}) {
  /** Ends an open question by letting the history go on to wherever it is now. */
  const pending = useRef<(() => void) | undefined>(undefined);
  const { status, proceed, reset } = useBlocker({
    shouldBlockFn: ({ current, next }) => {
      // Swiped forward again while asked: back where the input is, so nothing is lost. Blocking
      // this would make the router's history call `go(0)`, which reloads the page.
      const same =
        current.pathname === next.pathname &&
        JSON.stringify(current.search) === JSON.stringify(next.search);
      if (same) pending.current?.();
      return !same && hasUnsaved();
    },
    enableBeforeUnload: hasUnsaved,
    withResolver: true,
  });
  // Saving can finish while the question is open. Nothing is unsaved then, and without an answer
  // the address would stay on the other page while this one is still shown. Only when this
  // disappears: swiping back again replaces `proceed`, and that is no answer.
  useEffect(() => {
    pending.current = proceed;
  }, [proceed]);
  useEffect(() => () => pending.current?.(), []);
  if (status !== 'blocked') return children;
  return (
    <DiscardQuestion
      onStay={() => {
        onStay?.();
        reset();
      }}
      onDiscard={proceed}
    />
  );
}
