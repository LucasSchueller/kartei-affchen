import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  exploreReducer,
  initialExplore,
  type ExploreEvent,
  type ExploreState,
} from '@kartei/card-types';
import type { ReviewProps } from '../types';
import { useRevealSignal } from './reviewHooks';

/**
 * "Explore" behaviour of the image occlusion for lists: open parts one by one, tap an open one
 * again to mark it "not known". Any mark recommends "again"; the card counts as revealed once
 * every part is open.
 */
export function useExploreMarks(
  ids: readonly string[],
  {
    revealSignal,
    onReveal,
    onFailedSubItemsChange,
  }: Pick<ReviewProps<unknown>, 'revealSignal' | 'onReveal' | 'onFailedSubItemsChange'>,
) {
  const [state, dispatch] = useReducer(
    (s: ExploreState, e: ExploreEvent) => exploreReducer(s, e, ids),
    undefined,
    () => initialExplore(ids),
  );

  // Marks go out before the reveal so the log of this rating contains them.
  const sent = useRef<'fail' | 'none' | null>(null);
  useEffect(() => {
    onFailedSubItemsChange?.(state.failed);
    const key = state.failed.length > 0 ? 'fail' : 'none';
    if (state.complete && sent.current !== key) {
      sent.current = key;
      onReveal(key === 'fail' ? { suggested: 'fail' } : undefined);
    }
  }, [state, onReveal, onFailedSubItemsChange]);

  useRevealSignal(revealSignal, () => dispatch({ type: 'revealAll' }));

  const tap = useCallback((id: string) => dispatch({ type: 'tap', subItemId: id }), []);
  return { state, tap };
}
