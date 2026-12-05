/** Mirrors `ReviewMode` of `@kartei/session` (no dependency on it). */
export type ExploreReviewMode = 'scheduled' | 'offSchedule' | 'retryRound';

export interface ExploreState {
  /** Sub-item ids that are open, in the order they were opened. */
  revealed: readonly string[];
  /** Sub-item ids marked "not known". */
  failed: readonly string[];
  /** True once every sub-item is open. */
  complete: boolean;
}

export type ExploreEvent = { type: 'tap'; subItemId: string } | { type: 'revealAll' };

/**
 * Start state. In a retry round with marks from the last effective log only
 * the marked sub-items are hidden and the rest is open; otherwise all are hidden.
 */
export function initialExplore(
  subItemIds: readonly string[],
  o: { mode: ExploreReviewMode; previousFailed: readonly string[] },
): ExploreState {
  const marked = new Set(o.previousFailed.filter((id) => subItemIds.includes(id)));
  const targeted = o.mode === 'retryRound' && marked.size > 0;
  const revealed = targeted ? subItemIds.filter((id) => !marked.has(id)) : [];
  return { revealed, failed: [], complete: revealed.length === subItemIds.length };
}

/** Tap on a hidden field opens it; tap on an open field toggles "not known". */
export function exploreReducer(
  s: ExploreState,
  e: ExploreEvent,
  all: readonly string[],
): ExploreState {
  if (e.type === 'revealAll') {
    const revealed = [...s.revealed, ...all.filter((id) => !s.revealed.includes(id))];
    return { revealed, failed: s.failed, complete: true };
  }
  if (!all.includes(e.subItemId)) return s;
  if (!s.revealed.includes(e.subItemId)) {
    const revealed = [...s.revealed, e.subItemId];
    return { revealed, failed: s.failed, complete: all.every((id) => revealed.includes(id)) };
  }
  const failed = s.failed.includes(e.subItemId)
    ? s.failed.filter((id) => id !== e.subItemId)
    : [...s.failed, e.subItemId];
  return { ...s, failed };
}
