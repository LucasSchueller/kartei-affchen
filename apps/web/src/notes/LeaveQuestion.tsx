import { useBlocker } from '@tanstack/react-router';
import { DiscardQuestion } from '../a11y/DiscardQuestion';

/** Asks before unsaved input is lost, on every way out of the page. */
export function LeaveQuestion({ hasUnsaved }: { hasUnsaved: () => boolean }) {
  const blocker = useBlocker({
    shouldBlockFn: hasUnsaved,
    enableBeforeUnload: hasUnsaved,
    withResolver: true,
  });
  if (blocker.status !== 'blocked') return null;
  return <DiscardQuestion onStay={blocker.reset} onDiscard={blocker.proceed} />;
}
