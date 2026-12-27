import { useCallback, useMemo, useState } from 'react';

/** From this length on the streak is shown; shorter ones would flicker on every second card. */
export const STREAK_FROM = 3;

export interface Streak {
  /** Cards known in a row up to now. */
  current: number;
  best: number;
}

/** Streak of an answer history (true = known, null = card set aside, does not count). A miss just starts over, nothing is lost. */
export function streakOf(history: readonly (boolean | null)[]): Streak {
  let current = 0;
  let best = 0;
  for (const known of history) {
    if (known === null) continue;
    current = known ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { current, best };
}

/** What happened last; a card set aside is no step. Decides how the next card comes in. */
export type LastStep = 'known' | 'missed' | 'undo' | null;

/** Streak of the running session. Only in memory: it is a small cheer, not a statistic. */
export function useStreak() {
  const [history, setHistory] = useState<readonly (boolean | null)[]>([]);
  const [last, setLast] = useState<LastStep>(null);
  const add = useCallback((known: boolean | null) => {
    setHistory((h) => [...h, known]);
    setLast(known === null ? null : known ? 'known' : 'missed');
  }, []);
  const undo = useCallback(() => {
    setHistory((h) => h.slice(0, -1));
    setLast('undo');
  }, []);
  const streak = useMemo(() => streakOf(history), [history]);
  /** After a pause or a removed card the next one simply comes in, without a repeated cheer. */
  const settle = useCallback(() => setLast(null), []);
  return { streak, last, add, undo, settle };
}
