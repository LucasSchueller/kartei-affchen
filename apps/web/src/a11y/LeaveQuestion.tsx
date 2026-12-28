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
  const { status, proceed, reset } = useBlocker({
    shouldBlockFn: hasUnsaved,
    enableBeforeUnload: hasUnsaved,
    withResolver: true,
  });
  // Saving can finish while the question is open. Nothing is unsaved then, and without an answer
  // the address would stay on the other page while this one is still shown. Only when this
  // disappears: swiping back again replaces `proceed`, and that is no answer.
  const pending = useRef(proceed);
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
