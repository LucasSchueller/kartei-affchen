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
 * Start state: every field is hidden, also in a retry round (the earlier marks are only
 * highlighted by the view, they do not open the rest). Melli's answer, ADR 0010.
 */
export function initialExplore(subItemIds: readonly string[]): ExploreState {
  return { revealed: [], failed: [], complete: subItemIds.length === 0 };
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
