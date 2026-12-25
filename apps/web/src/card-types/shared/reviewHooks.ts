import { useEffect, useRef } from 'react';

/** Changes when a new card (other fields object) is shown, so the view starts fresh. */
export function useInstanceKey(fields: unknown, cardKey: string): string {
  const ids = useRef(new WeakMap<object, number>());
  const counter = useRef(0);
  const object = fields as object;
  let n = ids.current.get(object);
  if (n === undefined) {
    n = ++counter.current;
    ids.current.set(object, n);
  }
  return `${cardKey}-${n}`;
}

/**
 * Runs `onSignal` once per press of the primary action. A signal that already existed when the
 * card appeared belongs to the previous card.
 */
export function useRevealSignal(revealSignal: number, onSignal: () => void): void {
  const handled = useRef(revealSignal);
  const callback = useRef(onSignal);
  callback.current = onSignal;
  useEffect(() => {
    if (revealSignal === handled.current) return;
    handled.current = revealSignal;
    callback.current();
  }, [revealSignal]);
}
