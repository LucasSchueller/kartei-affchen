import { useCallback, useMemo, useState } from 'react';

/** From this length on the streak is shown; shorter ones would flicker on every second card. */
export const STREAK_FROM = 3;

export interface Streak {
  /** Cards known in a row up to now. */
  current: number;
  best: number;
}

/** Streak of an answer history (true = known). A miss just starts over, nothing is lost. */
export function streakOf(history: readonly boolean[]): Streak {
  let current = 0;
  let best = 0;
  for (const known of history) {
    current = known ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { current, best };
}

/** Streak of the running session. Only in memory: it is a small cheer, not a statistic. */
export function useStreak() {
  const [history, setHistory] = useState<readonly boolean[]>([]);
  const add = useCallback((known: boolean) => setHistory((h) => [...h, known]), []);
  const undo = useCallback(() => setHistory((h) => h.slice(0, -1)), []);
  const streak = useMemo(() => streakOf(history), [history]);
  return { streak, add, undo };
}
